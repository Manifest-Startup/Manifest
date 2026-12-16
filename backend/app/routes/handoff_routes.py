"""The browser page for a hand-off: the one step of an agent's task the person does themselves.

``GET /api/handoff?t=…`` shows what will happen; ``POST /api/handoff`` does it. See
``app/services/identity/handoffs.py`` for the actions and why each needs the person.

Rules, the same as the agent and CLI approval pages (ADR 0003, 0004):

- Only a browser signed in (session cookie) as the person the link was made for. A request
  carrying ``Authorization`` (an agent, the CLI, a script) is refused, so an agent can't
  complete its own hand-off. Guests are refused.
- ``step_up`` and ``standing_approval`` also need an Open Media sign-in from the last five
  minutes; the page sends the person to sign in again and comes back.
- The form carries an HMAC token bound to the browser session and the link (CSRF).
"""

from __future__ import annotations

import html
from urllib.parse import urlencode

from app.auth.current_user import (
    get_current_token_payload_optional,
    get_current_user_id_optional,
)
from app.routes.cli_auth_routes import _client_ip, _is_guest, _page, _signed_in_recently
from app.services.compliance.security_audit import record_security_event
from app.services.identity import cli_auth, handoffs, profile_picture
from app.utils.logger import logger
from fastapi import APIRouter, Request
from fastapi.responses import HTMLResponse, RedirectResponse

router = APIRouter(tags=["handoff"])

_NO_STORE = {"Cache-Control": "no-store", "Pragma": "no-cache", "X-Frame-Options": "DENY"}


def _error(request: Request, message: str, status_code: int = 400) -> HTMLResponse:
    return _page(
        request,
        "Manifest",
        f"<h1>This link can't be used</h1><p>{html.escape(message)}</p>"
        '<p class="note">Go back to your AI agent and ask it to try again.</p>',
        status_code,
    )


def _done(request: Request, title: str, message: str, extra_html: str = "") -> HTMLResponse:
    response = _page(
        request,
        title,
        f"<h1>{html.escape(title)}</h1><p>{html.escape(message)}</p>{extra_html}"
        '<p class="note">You can close this tab and tell your AI agent it\'s done.</p>',
    )
    if extra_html:
        response.headers.update(_NO_STORE)
    return response


def _self_url(token: str, **extra: str) -> str:
    return f"{handoffs.HANDOFF_PATH}?{urlencode({'t': token, **extra})}"


def _browser_person(request: Request, token: str, handoff: handoffs.Handoff, reauth: bool):
    """(payload, None) for the right signed-in browser, or (None, response) to send instead."""
    if request.headers.get("authorization"):
        return None, _error(
            request, "Open this link in your browser; your agent can't open it for you.", 403
        )
    payload = get_current_token_payload_optional(request) or {}
    user_id = str(get_current_user_id_optional(request) or "") if payload else ""
    if not user_id or payload.get("kind") in ("cli", "agent"):
        return None, RedirectResponse(
            f"/login?{urlencode({'next': _self_url(token)})}", status_code=303, headers=_NO_STORE
        )
    if user_id != handoff.user_id:
        return None, _error(
            request,
            "This link was made for a different Manifest account. Sign in as that account, "
            "or ask the agent signed in as you for a new link.",
            403,
        )
    if _is_guest(user_id):
        return None, _error(request, "Guest workspaces can't do this.", 403)
    if handoff.spec.fresh_sign_in and not _signed_in_recently(payload):
        if reauth:
            return None, _error(
                request, "Manifest could not confirm a fresh sign-in with Open Media.", 401
            )
        return None, RedirectResponse(
            f"/api/auth/open-media/start?{urlencode({'next': _self_url(token, reauth='1')})}",
            status_code=303,
            headers=_NO_STORE,
        )
    return payload, None


def _confirm_for(payload: dict, handoff: handoffs.Handoff) -> str:
    browser_sid = str(payload["sid"]) if payload.get("sid") else None
    return cli_auth.confirm_token(browser_sid, handoff.user_id, "handoff", handoff.jti)


def _form(token: str, confirm: str, inner: str, button: str, multipart: bool = False) -> str:
    enctype = ' enctype="multipart/form-data"' if multipart else ""
    return (
        f'<form method="post" action="{handoffs.HANDOFF_PATH}"{enctype}>'
        f'<input type="hidden" name="t" value="{html.escape(token)}">'
        f'<input type="hidden" name="confirm" value="{html.escape(confirm)}">'
        f"{inner}"
        f'<button class="primary" data-testid="handoff-submit" type="submit">{html.escape(button)}</button></form>'
        '<a class="secondary" href="/">Cancel</a>'
    )


def _body(handoff: handoffs.Handoff, token: str, confirm: str, problem: str = "") -> str:
    spec = handoff.spec
    warn = f'<p role="alert"><strong>{html.escape(problem)}</strong></p>' if problem else ""
    head = f"<h1>{html.escape(spec.title)}</h1>{warn}"
    if handoff.action == handoffs.STEP_UP:
        return head + (
            "<p>Your AI agent asked to do something sensitive as you (for example create an "
            "API key, export or erase data). Confirm to let that agent session do it for the "
            "next five minutes.</p>"
            + _form(token, confirm, "", "Confirm")
            + '<p class="note">Only confirm if you just asked your agent for this.</p>'
        )
    if handoff.action in (handoffs.OPENAI_KEY, handoffs.APOLLO_KEY):
        name = "OpenAI" if handoff.action == handoffs.OPENAI_KEY else "Apollo.io"
        field = (
            f'<input class="field" type="password" name="api_key" required '
            f'autocomplete="off" aria-label="{name} API key" placeholder="{name} API key">'
        )
        return head + (
            f"<p>Paste your {name} key. It's checked with {name}, stored encrypted and never "
            "shown to your agent or anyone else.</p>" + _form(token, confirm, field, "Save key")
        )
    if handoff.action == handoffs.STANDING_APPROVAL:
        p = handoff.params
        people = ", ".join("@" + html.escape(str(h)) for h in p.get("recipients", []))
        note = f"<p>Note: {html.escape(str(p.get('note')))}</p>" if p.get("note") else ""
        return head + (
            f"<p>Let Manifest send messages to <strong>{people}</strong> without asking each "
            f"time, up to <strong>{int(p.get('max_per_week', 0))} a week</strong> for "
            f"<strong>{int(p.get('days', 0))} days</strong>. Anyone else is still asked about, "
            "and you can stop it any time in Messages.</p>"
            + note
            + _form(token, confirm, "", "Allow")
        )
    if handoff.action == handoffs.API_KEY:
        p = handoff.params
        what = (
            "Replace an API key. The old key keeps working for 24 hours, then stops."
            if p.get("rotate_key_id")
            else "Create a new API key for one of your API clients."
        )
        details = []
        if p.get("name"):
            details.append(f"Name: <strong>{html.escape(str(p['name']))}</strong>")
        if p.get("expires_days"):
            details.append(f"Expires after <strong>{int(p['expires_days'])} days</strong>")
        if p.get("scopes"):
            details.append(
                "Access: <strong>" + html.escape(", ".join(map(str, p["scopes"]))) + "</strong>"
            )
        listed = "".join(f"<li>{d}</li>" for d in details)
        return head + (
            f"<p>{what} You'll see the key once, here; your agent never sees it.</p>"
            + (f"<ul>{listed}</ul>" if listed else "")
            + _form(token, confirm, "", "Create key")
        )
    field = (
        '<input class="field" type="file" name="file" required '
        'accept="image/png,image/jpeg,image/webp,image/gif" aria-label="Picture">'
    )
    return head + (
        "<p>PNG, JPEG, WebP or GIF, up to 3 MB.</p>"
        + _form(token, confirm, field, "Save picture", multipart=True)
    )


@router.get(handoffs.HANDOFF_PATH, include_in_schema=False)
def show_handoff(request: Request, t: str | None = None, reauth: str | None = None):
    try:
        handoff = handoffs.read(t)
    except handoffs.HandoffError as exc:
        return _error(request, str(exc))
    payload, response = _browser_person(request, str(t), handoff, bool(reauth))
    if response is not None:
        return response
    return _page(
        request, handoff.spec.title, _body(handoff, str(t), _confirm_for(payload, handoff))
    )


def _issue_api_key(request: Request, handoff: handoffs.Handoff) -> tuple[str, str, str]:
    """Create or rotate the key; the secret goes only into this page."""
    from app.security.permissions import filter_api_key_scopes
    from app.services.identity.api_keys import (
        DEFAULT_API_KEY_SCOPES,
        api_key_service,
        check_key_request,
    )
    from app.services.shared.cache import cache_get, cache_set

    p, user_id = handoff.params, handoff.user_id
    used = f"handoff-used:{handoff.jti}"
    if cache_get(used):
        raise ValueError("This link was already used. Ask your agent for a new one.")
    check_key_request(
        user_id,
        client_id=p.get("client_id"),
        rotate_key_id=p.get("rotate_key_id"),
        expires_days=p.get("expires_days"),
    )
    if p.get("rotate_key_id"):
        rotated = api_key_service.rotate_api_key(str(p["rotate_key_id"]), user_id)
        if not rotated:
            raise ValueError("API key not found.")
        key, event = rotated["new_key"], "api_key_rotated"
    else:
        scopes = filter_api_key_scopes(p.get("scopes") or DEFAULT_API_KEY_SCOPES)
        key = api_key_service.create_api_key(
            str(p["client_id"]), p.get("name") or "Agent key", p.get("expires_days"), scopes=scopes
        )
        event = "api_key_created"
    cache_set(used, True, handoffs.TTL_SECONDS)
    record_security_event(
        event,
        user_id=user_id,
        request_ip=_client_ip(request),
        actor_id=user_id,
        actor_type="user",
        target_type="api_key",
        target_id=str(key.get("id") or ""),
        outcome="success",
        metadata={"via": "handoff"},
    )
    secret = (
        '<p><label for="new-key">Your new key</label></p>'
        f'<input class="field" id="new-key" readonly value="{html.escape(str(key["full_key"]))}" '
        'data-testid="handoff-api-key">'
        "<p><strong>Copy it now.</strong> Manifest stores only a hash, so it can't be shown again.</p>"
    )
    return "Key created", "Store this key somewhere safe, like your password manager.", secret


async def _perform(request: Request, handoff: handoffs.Handoff, form) -> tuple[str, str]:
    """Do the action; returns (title, message) for the done page. Raises ValueError to retry."""
    action, user_id = handoff.action, handoff.user_id
    if action == handoffs.STEP_UP:
        handoffs.grant_step_up(
            handoff, request_ip=_client_ip(request), user_agent=request.headers.get("user-agent")
        )
        record_security_event(
            "step_up_granted_to_agent",
            user_id=user_id,
            request_ip=_client_ip(request),
            session_id=handoff.session_id,
            actor_id=user_id,
            actor_type="user",
        )
        return "Confirmed", "Your agent can finish what it was doing for the next five minutes."
    if action == handoffs.OPENAI_KEY:
        from app.services.ai.user_keys import save_user_key

        await save_user_key(user_id, str(form.get("api_key") or ""))
        return "Key saved", "Manifest will use your OpenAI key for AI features."
    if action == handoffs.APOLLO_KEY:
        from app.services.integrations.discovery_connectors import save_apollo_key

        save_apollo_key(user_id, str(form.get("api_key") or ""))
        return "Key saved", "Prospect searches will use your Apollo.io account."
    if action == handoffs.STANDING_APPROVAL:
        from app.db.database import create_database_client
        from app.services.goals import policy

        p = handoff.params
        policy.grant(
            create_database_client(),
            user_id,
            action=str(p.get("action") or "message.send"),
            recipients=list(p.get("recipients") or []),
            max_per_week=int(p.get("max_per_week") or 0),
            days=int(p.get("days") or 0),
            note=str(p.get("note") or ""),
        )
        return "Allowed", "Manifest will send to these people without asking, within the limit."
    upload = form.get("file")
    if upload is None or not hasattr(upload, "file"):
        raise ValueError("Choose a picture first.")
    data = upload.file.read(profile_picture.MAX_BYTES + 1)
    profile_picture.store(user_id, data, getattr(upload, "content_type", None))
    return "Picture saved", "Your new picture is on your profile."


@router.post(handoffs.HANDOFF_PATH, include_in_schema=False)
async def complete_handoff(request: Request):
    form = await request.form()
    token = str(form.get("t") or "")
    try:
        handoff = handoffs.read(token)
    except handoffs.HandoffError as exc:
        return _error(request, str(exc))
    payload, response = _browser_person(request, token, handoff, reauth=True)
    if response is not None:
        return response
    expected = _confirm_for(payload, handoff)
    if not cli_auth.confirm_token_valid(str(form.get("confirm") or ""), expected):
        return _error(request, "This form isn't valid for your session. Open the link again.", 403)
    extra = ""
    try:
        if handoff.action == handoffs.API_KEY:
            title, message, extra = _issue_api_key(request, handoff)
        else:
            title, message = await _perform(request, handoff, form)
    except ValueError as exc:  # bad key, wrong file, invalid grant: let them fix it here
        return _page(request, handoff.spec.title, _body(handoff, token, expected, str(exc)), 400)
    except Exception as exc:  # noqa: BLE001 - never show internals on this page
        logger.warning("[handoff] %s failed: %s", handoff.action, type(exc).__name__)
        return _error(request, "Manifest couldn't finish this just now. Try again.", 500)
    return _done(request, title, message, extra)
