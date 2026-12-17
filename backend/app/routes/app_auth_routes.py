"""Sign in to the Manifest app: the app shows the web app, signed in the same way (ADR 0030).

The app (Expo, iOS and Android) hosts the web UI in a web view. Open Media sign-in uses
passkeys on ``openmedia.site``, which only the system browser can offer, so the app signs
in there and hands the browser session over to its web view:

1. The app opens ``GET /api/auth/app/authorize?state=…&code_challenge=…&code_challenge_method=S256``
   in the system sign-in sheet (``ASWebAuthenticationSession`` / Custom Tabs).
2. Signed out, a guest, or not signed in recently: Open Media sign-in first, then back here.
3. The person confirms "Sign in to the Manifest app on this device"; the sheet is sent to
   ``manifest://signed-in?code=…&state=…`` with a one-time code.
4. The web view posts ``code`` + ``code_verifier`` to ``POST /api/auth/app/session``, which
   sets the session cookie in the web view and continues to the app.

Same rules as the CLI (ADR 0003), whose code service this reuses: a confirmation page bound to
the browser session (CSRF), a fresh Open Media sign-in, a short-lived single-use code bound to
the PKCE challenge, and a code that only redeems while the approving session is still active.
The confirmation step is what stops a link to this page, opened by someone else's app that
claims the ``manifest:`` scheme, from signing that app in silently.
"""

from __future__ import annotations

import html
from urllib.parse import urlencode

from app.auth.current_user import (
    create_session_token,
    get_current_token_payload_optional,
    get_current_user_id_optional,
)
from app.routes.auth_routes import safe_next
from app.routes.cli_auth_routes import (
    _client_ip,
    _error_page,
    _is_guest,
    _page,
    _signed_in_recently,
)
from app.security.cookies import set_auth_cookies
from app.services.compliance.security_audit import record_security_event
from app.services.identity import cli_auth
from app.services.identity.guest_workspace import claim_guest_workspace
from app.services.identity.sessions import is_session_active
from app.utils.logger import logger
from fastapi import APIRouter, Form, Request
from fastapi.responses import RedirectResponse

router = APIRouter(prefix="/api/auth/app", tags=["auth"])

AUTHORIZE_PATH = "/api/auth/app/authorize"
APP_REDIRECT_URI = "manifest://signed-in"
APP_CODE_AUDIENCE = "manifest-app-code"
_NO_STORE = {"Cache-Control": "no-store", "Pragma": "no-cache", "X-Frame-Options": "DENY"}


def _sign_in_first(base: dict[str, str], reauth: bool) -> RedirectResponse:
    next_path = f"{AUTHORIZE_PATH}?{urlencode({**base, 'reauth': '1'} if reauth else base)}"
    return RedirectResponse(
        f"/api/auth/open-media/start?{urlencode({'next': next_path})}",
        status_code=303,
        headers=_NO_STORE,
    )


@router.get("/authorize", include_in_schema=False)
def app_authorize(
    request: Request,
    state: str | None = None,
    code_challenge: str | None = None,
    code_challenge_method: str | None = None,
    confirm: str | None = None,
    deny: str | None = None,
    reauth: str | None = None,
):
    try:
        cli_auth.validate_pkce_params(state, code_challenge, code_challenge_method)
    except cli_auth.CliAuthError as exc:
        return _error_page(request, str(exc))
    assert state is not None and code_challenge is not None
    base = {"state": state, "code_challenge": code_challenge, "code_challenge_method": "S256"}

    if deny:
        query = urlencode({"error": "access_denied", "state": state})
        return RedirectResponse(f"{APP_REDIRECT_URI}?{query}", status_code=303, headers=_NO_STORE)

    payload = get_current_token_payload_optional(request) or {}
    user_id = get_current_user_id_optional(request) if payload else None
    signed_in = bool(user_id) and payload.get("kind") not in ("cli", "agent")
    if not signed_in or _is_guest(str(user_id)) or not _signed_in_recently(payload):
        if reauth:
            return _error_page(
                request, "Manifest could not confirm a fresh sign-in with Open Media.", 401
            )
        return _sign_in_first(base, reauth=signed_in)
    user_id = str(user_id)
    browser_sid = str(payload["sid"]) if payload.get("sid") else None
    expected = cli_auth.confirm_token(browser_sid, user_id, APP_REDIRECT_URI, state, code_challenge)

    if confirm is not None:
        if not cli_auth.confirm_token_valid(confirm, expected):
            return _error_page(request, "This sign-in link is not valid for your session.", 403)
        code = cli_auth.issue_code(
            user_id=user_id,
            email=payload.get("email"),
            browser_session_id=browser_sid,
            auth_iat=payload.get("auth_iat"),
            redirect_uri=APP_REDIRECT_URI,
            code_challenge=code_challenge,
            audience=APP_CODE_AUDIENCE,
        )
        query = urlencode({"code": code, "state": state})
        return RedirectResponse(f"{APP_REDIRECT_URI}?{query}", status_code=303, headers=_NO_STORE)

    allow_href = f"{AUTHORIZE_PATH}?{urlencode({**base, 'confirm': expected})}"
    deny_href = f"{AUTHORIZE_PATH}?{urlencode({**base, 'deny': '1'})}"
    who = html.escape(str(payload.get("email") or "your account"))
    return _page(
        request,
        "Sign in to the Manifest app",
        f"""<h1>Sign in to the Manifest app?</h1>
<p>The Manifest app on this device will be signed in as <strong>{who}</strong>.</p>
<a class="primary" data-testid="app-allow" href="{html.escape(allow_href)}">Continue</a>
<a class="secondary" data-testid="app-deny" href="{html.escape(deny_href)}">Cancel</a>
<p class="note">Only continue if you just tapped Sign in in the Manifest app. You can sign it out any time under Account → Security → Active sessions.</p>""",
    )


APP_USER_AGENT = "ManifestApp/"


def _started_by_the_app(request: Request) -> bool:
    """The app's web view, navigating itself: never a form on another site.

    A cross-site form could otherwise sign someone's browser in to an attacker's account
    (login CSRF). Three checks, so a browser that omits one header is still covered: the
    app's user agent, no cross-site ``Sec-Fetch-Site``, and no foreign ``Origin``.
    """
    if APP_USER_AGENT not in request.headers.get("user-agent", ""):
        return False
    if request.headers.get("sec-fetch-site", "none") not in ("none", "same-origin"):
        return False
    origin = request.headers.get("origin")
    own = f"{request.url.scheme}://{request.url.netloc}"
    return origin in (None, "null", own)


@router.post("/session", include_in_schema=False)
def app_session(
    request: Request,
    code: str = Form(..., min_length=1, max_length=4096),
    code_verifier: str = Form(..., min_length=43, max_length=128),
    next: str | None = Form(None, max_length=512),
):
    """Redeem the code in the app's web view: set its session cookie, then open the app."""
    if not _started_by_the_app(request):
        return _error_page(request, "Open the Manifest app to finish signing in.", 403)
    try:
        grant = cli_auth.redeem_code(
            code, code_verifier, APP_REDIRECT_URI, audience=APP_CODE_AUDIENCE
        )
    except cli_auth.CliAuthError as exc:
        return _error_page(request, f"{exc} Tap Sign in again.", 400)
    if grant.browser_session_id and not is_session_active(grant.browser_session_id, grant.user_id):
        return _error_page(request, "That sign-in was signed out. Tap Sign in again.", 400)

    # A guest workspace started in the app moves into the account, as on the web.
    merged = 0
    current = get_current_user_id_optional(request)
    if current and str(current) != grant.user_id and _is_guest(str(current)):
        try:
            merged = claim_guest_workspace(grant.user_id, str(current))
        except Exception as exc:  # sign-in still succeeds; the guest row keeps its TTL
            logger.warning("[auth] app guest workspace merge failed: %s", exc)

    next_path = safe_next(next)
    if merged:
        next_path = f"{next_path}{'&' if '?' in next_path else '?'}{urlencode({'merged': merged})}"
    response = RedirectResponse(next_path, status_code=303, headers=_NO_STORE)
    set_auth_cookies(
        response, create_session_token(grant.user_id, email=grant.email, request=request), request
    )
    record_security_event(
        "login_success",
        user_id=grant.user_id,
        request_ip=_client_ip(request),
        actor_id=grant.user_id,
        actor_type="user",
        action="login",
        target_type="user",
        target_id=grant.user_id,
        outcome="success",
        user_agent=request.headers.get("user-agent"),
        metadata={"provider": "open_media", "via": "app", "guest_ideas_merged": merged},
    )
    return response
