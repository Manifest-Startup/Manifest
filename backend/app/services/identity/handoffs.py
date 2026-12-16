"""Hand-offs: the one step of an agent's task that the person does in their browser.

Agents can do everything a person can do in Manifest (ADR 0004). A few steps must still be
done by the person's own hand, because doing them through an agent would defeat their point:

- ``step_up``: confirm it's really them (a fresh Open Media sign-in) before a sensitive action
  such as creating an API key, erasing the account or a bulk export. The agent's session
  then passes the step-up check for five minutes.
- ``openai_key`` / ``apollo_key``: type a secret key. Keys never go through chat or an
  agent's context; the page saves it straight to the encrypted key store.
- ``standing_approval``: give Manifest standing permission to message named people
  (ADR 0022). An agent can prepare the grant, but only the person can give it.
- ``profile_picture``: choose a picture file from their device.

The agent asks for a hand-off and gets a link (``HandoffLink``). The link is a short-lived,
signed token bound to the person, to the agent session that asked and to exactly what will
happen; nothing is stored until the person acts. The page (``app/routes/handoff_routes.py``)
opens only in a browser signed in as the same person, shows what will happen, and does it on
an HMAC-bound Allow (the same CSRF rule as the agent and CLI approval pages). The agent then
checks the result with an ordinary read tool and carries on.
"""

from __future__ import annotations

import hashlib
import time
import uuid
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import quote

import jwt
from app.security.config import session_secret

HANDOFF_PATH = "/api/handoff"
AUDIENCE = "manifest-handoff"
TTL_SECONDS = 15 * 60
STEP_UP_GRANT_SECONDS = 5 * 60

STEP_UP = "step_up"
OPENAI_KEY = "openai_key"
APOLLO_KEY = "apollo_key"
STANDING_APPROVAL = "standing_approval"
PROFILE_PICTURE = "profile_picture"
API_KEY = "api_key"


@dataclass(frozen=True)
class Action:
    title: str  # the page heading
    tell_person: str  # what the agent says when it hands the link over
    check_with: str  # the read tool that shows the result
    fresh_sign_in: bool  # the page asks for an Open Media sign-in within 5 minutes
    needs_agent_session: bool = False


ACTIONS: dict[str, Action] = {
    STEP_UP: Action(
        title="Confirm it's you",
        tell_person=(
            "This needs a fresh confirmation that it's really you. Open the link, sign in "
            "with Open Media if asked and choose Confirm; then tell me and I'll continue."
        ),
        check_with="retry the same tool",
        fresh_sign_in=True,
        needs_agent_session=True,
    ),
    OPENAI_KEY: Action(
        title="Add your OpenAI key",
        tell_person=(
            "Open the link and paste your OpenAI key there (never in this chat); it's saved "
            "encrypted and I never see it. Tell me when it's done."
        ),
        check_with="ai_key_status",
        fresh_sign_in=False,
    ),
    APOLLO_KEY: Action(
        title="Add your Apollo.io key",
        tell_person=(
            "Open the link and paste your Apollo.io key there (never in this chat); it's "
            "saved encrypted and I never see it. Tell me when it's done."
        ),
        check_with="apollo_key_status",
        fresh_sign_in=False,
    ),
    STANDING_APPROVAL: Action(
        title="Send without asking",
        tell_person=(
            "Only you can give Manifest standing permission. Open the link, check the people, "
            "weekly limit and dates, and choose Allow if they're right. Tell me when it's done."
        ),
        check_with="standing_authorizations",
        fresh_sign_in=True,
    ),
    API_KEY: Action(
        title="Create an API key",
        tell_person=(
            "Open the link, check the details and choose Create. The key is shown only to you, "
            "once, on that page (never in this chat): copy it where your script needs it. Tell "
            "me when it's done."
        ),
        check_with="keys_clients",
        fresh_sign_in=True,
    ),
    PROFILE_PICTURE: Action(
        title="Choose your picture",
        tell_person="Open the link and choose the picture from your device. Tell me when it's done.",
        check_with="me",
        fresh_sign_in=False,
    ),
}


class HandoffError(ValueError):
    """The link is unknown, expired or not for this action."""


@dataclass(frozen=True)
class Handoff:
    action: str
    user_id: str
    session_id: str | None
    params: dict[str, Any] = field(default_factory=dict)
    jti: str = ""
    expires_at: int = 0

    @property
    def spec(self) -> Action:
        return ACTIONS[self.action]


@dataclass(frozen=True)
class HandoffLink:
    action: str
    url: str
    message: str
    check_with: str
    expires_at: int


def _key() -> bytes:
    return hashlib.sha256(f"{session_secret()}:handoff".encode()).digest()


def create(
    *,
    user_id: str,
    session_id: str | None,
    action: str,
    site_origin: str,
    params: dict[str, Any] | None = None,
    now: float | None = None,
) -> HandoffLink:
    """Sign a hand-off link for ``user_id``; nothing is stored until the person acts."""
    spec = ACTIONS.get(action)
    if spec is None:
        raise HandoffError(f"Unknown hand-off {action!r}.")
    if spec.needs_agent_session and not session_id:
        raise HandoffError("This hand-off needs a signed-in agent or CLI session.")
    issued = int(now if now is not None else time.time())
    expires_at = issued + TTL_SECONDS
    token = jwt.encode(
        {
            "aud": AUDIENCE,
            "sub": str(user_id),
            "sid": str(session_id) if session_id else None,
            "act": action,
            "prm": params or {},
            "iat": issued,
            "exp": expires_at,
            "jti": uuid.uuid4().hex,
        },
        _key(),
        algorithm="HS256",
    )
    return HandoffLink(
        action=action,
        url=f"{site_origin.rstrip('/')}{HANDOFF_PATH}?t={quote(token)}",
        message=spec.tell_person,
        check_with=spec.check_with,
        expires_at=expires_at,
    )


def read(token: str | None) -> Handoff:
    """Verify a hand-off token; raises ``HandoffError`` with a message for the person."""
    if not token:
        raise HandoffError("This link is incomplete. Ask your agent for a new one.")
    try:
        claims = jwt.decode(str(token), _key(), algorithms=["HS256"], audience=AUDIENCE)
    except jwt.ExpiredSignatureError:
        raise HandoffError("This link expired. Ask your agent for a new one.") from None
    except jwt.PyJWTError:
        raise HandoffError("This link isn't valid. Ask your agent for a new one.") from None
    action = str(claims.get("act") or "")
    if action not in ACTIONS or not claims.get("sub"):
        raise HandoffError("This link isn't valid. Ask your agent for a new one.")
    params = claims.get("prm")
    return Handoff(
        action=action,
        user_id=str(claims["sub"]),
        session_id=str(claims["sid"]) if claims.get("sid") else None,
        params=params if isinstance(params, dict) else {},
        jti=str(claims.get("jti") or ""),
        expires_at=int(claims.get("exp") or 0),
    )


def grant_step_up(handoff: Handoff, *, request_ip: str | None, user_agent: str | None) -> None:
    """Let the agent session that asked pass the step-up check for five minutes."""
    from app.db.database import get_db_connection

    if handoff.action != STEP_UP or not handoff.session_id:
        raise HandoffError("This link can't confirm a sign-in.")
    with get_db_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO step_up_verifications
                    (user_id, session_id, method, verified_at, expires_at, request_ip, user_agent)
                VALUES (%s, %s, 'handoff', NOW(), NOW() + (%s || ' seconds')::interval, %s, %s)
                """,
                (
                    handoff.user_id,
                    handoff.session_id,
                    str(STEP_UP_GRANT_SECONDS),
                    request_ip,
                    (user_agent or "")[:400] or None,
                ),
            )
        conn.commit()
