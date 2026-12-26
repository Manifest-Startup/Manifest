import os
from datetime import UTC, datetime, timedelta
from typing import Any

import jwt
from app.security.config import demo_mode_enabled, session_secret
from app.services.identity.sessions import (
    CLI_SESSION_IDLE_TIMEOUT_SECONDS,
    CLI_SESSION_TTL_DAYS,
    cached_session_auth,
    create_user_session,
    is_session_active,
    load_session_auth,
    load_user_auth,
    remember_session_auth,
    touch_session,
)
from app.utils.logger import logger
from dotenv import load_dotenv
from fastapi import HTTPException, Request
from fastapi.security import HTTPBearer


def _is_user_disabled(user_id: str) -> bool:
    """Return True if the user has been deactivated (e.g. by SCIM).

    Disabled accounts must not be able to use existing tokens — this is
    the second half of SCIM deprovisioning (the first half being the
    session revocation done at PATCH/DELETE time).
    """
    try:
        from app.db.database import get_db_connection

        with get_db_connection() as conn, conn.cursor() as cur:
            cur.execute(
                "SELECT disabled_at FROM users WHERE user_id = %s",
                (user_id,),
            )
            row = cur.fetchone()
        return bool(row and row.get("disabled_at") is not None)
    except Exception as exc:  # pragma: no cover - fail-closed only on real check
        logger.debug("[auth_utils] disabled-user check failed (allowing): %s", exc)
        return False


if os.path.exists(".env"):
    load_dotenv()

security = HTTPBearer()

SESSION_SECRET = session_secret()

# Backward-compatible aliases used by older tests/routes.
SUPABASE_JWT_SECRET = SESSION_SECRET
SUPABASE_URL = os.getenv("SUPABASE_URL", "https://test.supabase.co")

DEMO_MODE = demo_mode_enabled()
if DEMO_MODE and not os.getenv("DEMO_MODE"):
    logger.info("[auth_utils] DEMO_MODE auto-enabled for non-production local development")
# .env can contain empty keys (e.g. DEMO_USER_EMAIL=) — use defaults instead of a blank value.
DEMO_USER_ID = os.getenv("DEMO_USER_ID", "demo-user-123") or "demo-user-123"
DEMO_USER_EMAIL = (
    os.getenv("DEMO_USER_EMAIL", "hello@manifeststartup.com") or "hello@manifeststartup.com"
)


def _extract_token(request: Request):
    """Try to pull the session token from either an HTTP-only cookie or
    from an `Authorization: Bearer <token>` header.

    Returns:
        str | None – The raw JWT if found, otherwise None.
    """
    token = request.cookies.get("session_token")
    if token:
        return token

    token = request.cookies.get("access_token")
    if token:
        return token

    auth_header = request.headers.get("Authorization")
    if auth_header and auth_header.startswith("Bearer "):
        token = auth_header.split("Bearer ")[1]
        return token

    return None


def generate_demo_token(user_id: str, email: str) -> str:
    """Create a signed JWT for demo mode."""
    payload = {
        "sub": user_id,
        "email": email,
        "iss": "manifest-demo",
    }
    return jwt.encode(payload, SESSION_SECRET, algorithm="HS256")


SESSION_TTL = timedelta(days=7)


def create_session_token(
    user_id: str,
    email: str | None = None,
    request: Request | None = None,
) -> str:
    """Mint the Manifest session JWT (HS256) backed by a ``user_sessions`` row.

    ``auth_iat`` records when the person actually signed in (with Open Media);
    ``app.security.step_up`` treats a recent one as a fresh re-authentication.
    """
    session_id = create_user_session(user_id, request)
    now = datetime.now(UTC)
    payload = {
        "sub": user_id,
        "email": email,
        "sid": session_id,
        "iat": now,
        "auth_iat": int(now.timestamp()),
        "exp": now + SESSION_TTL,
    }
    return jwt.encode(payload, SESSION_SECRET, algorithm="HS256")


# CLI and AI-agent sessions (ADR 0003, 0004): longer idle window, label kept on use.
LONG_LIVED_KINDS = frozenset({"cli", "agent"})


def create_cli_session_token(
    user_id: str,
    *,
    email: str | None,
    label: str,
    auth_iat: int | None,
    request: Request | None = None,
    kind: str = "cli",
    token_ttl: timedelta | None = None,
    extra_claims: dict[str, Any] | None = None,
) -> tuple[str, datetime]:
    """Mint a revocable, longer-lived Manifest CLI session (ADR 0003).

    ``auth_iat`` is copied from the browser session that approved the CLI, so a CLI
    token never looks like a fresher sign-in than the person actually did.
    Returns the token and its expiry.
    """
    session_id = create_user_session(user_id, request, ttl_days=CLI_SESSION_TTL_DAYS, label=label)
    now = datetime.now(UTC)
    expires_at = now + (token_ttl or timedelta(days=CLI_SESSION_TTL_DAYS))
    payload = {
        **(extra_claims or {}),
        "sub": user_id,
        "email": email,
        "sid": session_id,
        "kind": kind,
        "iat": now,
        "auth_iat": int(auth_iat or now.timestamp()),
        "exp": expires_at,
    }
    return jwt.encode(payload, SESSION_SECRET, algorithm="HS256"), expires_at


def _session_is_active(payload: dict[str, Any]) -> bool:
    """The ``user_sessions`` row behind a token is live (tokens without ``sid`` pass)."""
    session_id, user_id = payload.get("sid"), payload.get("sub")
    if not session_id or not user_id:
        return True
    if payload.get("kind") in LONG_LIVED_KINDS:
        return is_session_active(
            str(session_id), str(user_id), idle_timeout_seconds=CLI_SESSION_IDLE_TIMEOUT_SECONDS
        )
    return is_session_active(str(session_id), str(user_id))


def _check_session(payload: dict[str, Any]) -> tuple[bool, dict | None]:
    """(session is live, the user's auth row or None when it was not loaded).

    One autocommit round trip (session joined with user, ``load_session_auth``),
    cached per session for up to 30 s (``sessions.AUTH_CACHE_TTL_SECONDS``). If that
    query fails, the separate checks run instead, with their fail-open behaviour.
    """
    session_id, user_id = payload.get("sid"), payload.get("sub")
    if not user_id:
        return True, None
    sid, uid = (str(session_id) if session_id else None), str(user_id)
    row = cached_session_auth(sid, uid)
    if row is not None:
        return True, row
    try:
        if sid:
            idle = (
                CLI_SESSION_IDLE_TIMEOUT_SECONDS
                if payload.get("kind") in LONG_LIVED_KINDS
                else None
            )
            row = load_session_auth(sid, uid, idle_timeout_seconds=idle)
        else:
            row = load_user_auth(uid)
    except Exception as exc:  # noqa: BLE001 - fall back to the one-check-per-query path
        logger.debug("[auth_utils] joined session check failed, using fallback: %s", exc)
        return _session_is_active(payload), None
    if row is None:
        return False, None
    remember_session_auth(sid, uid, row)
    return True, row


def _user_disabled(user_id: str, row: dict | None) -> bool:
    if row is None:
        return _is_user_disabled(user_id)
    return row.get("disabled_at") is not None


def _keep_auth_row(request: Request, user_id: str, row: dict | None) -> None:
    """Let RBAC in this request reuse the user row the session check loaded."""
    cache = _request_cache(request)
    if cache is not None and row is not None:
        cache["user_row"] = (str(user_id), row)


def request_auth_row(request: Request | None, user_id: str) -> dict | None:
    """The user's auth row (``disabled_at`` + RBAC columns) loaded for this request, if any."""
    cache = _request_cache(request) if request is not None else None
    entry = cache.get("user_row") if cache else None
    if entry and entry[0] == str(user_id):
        return entry[1]
    return None


def _touch(payload: dict[str, Any], request: Request) -> None:
    session_id = payload.get("sid")
    if payload.get("kind") in LONG_LIVED_KINDS:
        touch_session(str(session_id) if session_id else None, request, keep_user_agent=True)
    else:
        touch_session(str(session_id) if session_id else None, request)


def decode_session_token(token: str) -> dict[str, Any] | None:
    """The verified claims of a session JWT, or None when it is invalid or expired."""
    try:
        return jwt.decode(token, SESSION_SECRET, algorithms=["HS256"])
    except jwt.ExpiredSignatureError:
        logger.info("[auth_utils] Session token expired")
        return None
    except Exception as e:
        logger.info("[auth_utils] Failed to decode session token: %s", type(e).__name__)
        return None


def _resolve_current_user_id(request: Request):
    """Decode the session JWT from the incoming request and return the user_id
    (`sub` claim). Raises HTTP 401 if the token is missing or invalid.
    """
    token = _extract_token(request)
    if not token:
        raise HTTPException(status_code=401, detail="Missing token")

    try:
        payload = jwt.decode(
            token,
            SESSION_SECRET,
            algorithms=["HS256"],
        )
        user_id = payload.get("sub")
        if not user_id:
            raise HTTPException(status_code=401, detail="Invalid token: no user ID")

        active, row = _check_session(payload)
        if not active:
            raise HTTPException(status_code=401, detail="Session expired. Please sign in again.")

        if _user_disabled(user_id, row):
            logger.info("[auth_utils] Token rejected: user disabled (user_id=%s)", user_id)
            raise HTTPException(status_code=403, detail="Account disabled")

        _touch(payload, request)
        _keep_auth_row(request, user_id, row)
        return user_id
    except HTTPException:
        raise
    except jwt.ExpiredSignatureError:
        logger.info("[auth_utils] Token has expired")
        raise HTTPException(status_code=401, detail="Token has expired") from None
    except Exception as e:
        logger.error(f"[auth_utils] Token validation failed: {e}")
        raise HTTPException(status_code=401, detail="Invalid or expired token") from e


def _resolve_current_user_id_optional(request: Request):
    """Same as get_current_user_id but returns None instead of raising
    an exception if the user is not authenticated.
    """
    token = _extract_token(request)
    if not token:
        return None

    try:
        payload = jwt.decode(
            token,
            SESSION_SECRET,
            algorithms=["HS256"],
        )
        user_id = payload.get("sub")
        active, row = _check_session(payload)
        if not active:
            return None
        if user_id and _user_disabled(user_id, row):
            return None
        _touch(payload, request)
        if user_id:
            _keep_auth_row(request, user_id, row)
        return user_id
    except Exception as e:
        logger.info(f"[auth_utils] Token validation failed (optional): {e}")
        return None


def get_current_token_payload_optional(request: Request) -> dict | None:
    token = _extract_token(request)
    if not token:
        return None
    try:
        payload = jwt.decode(token, SESSION_SECRET, algorithms=["HS256"])
        if not _check_session(payload)[0]:
            return None
        _touch(payload, request)
        return payload
    except Exception:
        return None


def get_current_session_id_optional(request: Request) -> str | None:
    payload = get_current_token_payload_optional(request)
    if not payload:
        return None
    session_id = payload.get("sid")
    return str(session_id) if session_id else None


def require_user_id(request: Request) -> str:
    """FastAPI dependency: the signed-in user's id, or HTTP 401."""
    return get_current_user_id(request)


# --- Per-request memoization -------------------------------------------------
# One GraphQL request runs the auth gate and then each resolver's own check;
# without this every call re-validated the session, re-read the user row and
# rewrote last_seen_at. The first result (user id or auth error) is kept in the
# ASGI scope, which lives exactly as long as the request.
_AUTH_CACHE_KEY = "manifest.auth_cache"


def _request_cache(request: Request) -> dict | None:
    scope = getattr(request, "scope", None)
    if not isinstance(scope, dict):
        return None  # test doubles: no caching
    return scope.setdefault(_AUTH_CACHE_KEY, {})


def get_current_user_id(request: Request):
    """Decode the session JWT from the incoming request and return the user_id
    (`sub` claim). Raises HTTP 401 if the token is missing or invalid.
    Validated once per request; later calls reuse the result.
    """
    cache = _request_cache(request)
    if cache is not None and "required" in cache:
        ok, value = cache["required"]
        if ok:
            return value
        raise value
    try:
        user_id = _resolve_current_user_id(request)
    except HTTPException as exc:
        if cache is not None:
            cache["required"] = (False, exc)
        raise
    if cache is not None:
        cache["required"] = (True, user_id)
        cache.setdefault("optional", user_id)
    return user_id


def get_current_user_id_optional(request: Request):
    """Same as get_current_user_id but returns None instead of raising
    an exception if the user is not authenticated. Memoized per request.
    """
    cache = _request_cache(request)
    if cache is not None and "optional" in cache:
        return cache["optional"]
    if cache is not None and "required" in cache:
        ok, value = cache["required"]
        return value if ok else None
    user_id = _resolve_current_user_id_optional(request)
    if cache is not None:
        cache["optional"] = user_id
    return user_id


_API_KEY_SCOPES = "manifest.api_key_scopes"


def accept_api_key(request: Request, user_id: str, scopes: list[str]) -> bool:
    """Sign this one request in as an API key's owner; False when the account is disabled.
    The scopes stay with the request, and GraphQL's auth gate holds every field to them."""
    if _user_disabled(user_id, None):
        return False
    cache = _request_cache(request)
    if cache is None:
        return False
    cache["required"] = (True, user_id)
    cache["optional"] = user_id
    request.scope[_API_KEY_SCOPES] = list(scopes)
    return True


def api_key_scopes(request: Request | None) -> list[str] | None:
    """The API key's scopes when a key made this request, None for a signed-in person."""
    scope = getattr(request, "scope", None)
    return scope.get(_API_KEY_SCOPES) if isinstance(scope, dict) else None


VOICE_USER_AGENT = "manifest-voice"


def made_by_hand(request: Request | None) -> bool:
    """True when the person made this request in Manifest's own app.

    False for everything that acts for them: API keys, AI agents and the CLI (their sessions say
    so) and Manifest's voice agent, which borrows the person's session and names itself.
    """
    if request is None or api_key_scopes(request) is not None:
        return False
    if (request.headers.get("user-agent") or "").startswith(VOICE_USER_AGENT):
        return False
    payload = decode_session_token(_extract_token(request) or "")
    return payload is not None and payload.get("kind") not in LONG_LIVED_KINDS


def prime_request_auth(request: Request) -> None:
    """Validate the request's session now (call from a worker thread, not the event loop).

    GraphQL's auth gate and resolvers call ``get_current_user_id`` synchronously on
    the event loop; priming it in the (threadpool) context getter means those calls
    are answered from the per-request memo without touching the database.
    """
    if not _extract_token(request):
        return
    try:
        get_current_user_id(request)
    except HTTPException:
        pass
    except Exception as exc:  # noqa: BLE001 - the resolvers' own calls report it
        logger.debug("[auth_utils] auth priming failed: %s", exc)
