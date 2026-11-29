"""Who is on the other end of a WebSocket, and may their browser open it?

Shared by live voice (``/api/voice-agent/live``) and GraphQL subscriptions (``/graphql``).
Browsers authenticate with the session cookie and must come from a Manifest origin:
WebSockets skip CORS, so without the Origin check another site could open a socket that
rides the cookie (cross-site WebSocket hijacking). The CLI and other agents send
``Authorization: Bearer <session token>`` instead, which another site cannot attach.
"""

from __future__ import annotations

import os
from urllib.parse import urlsplit

from app.security.config import frontend_origins_from_env, is_production_environment
from starlette.requests import HTTPConnection


def session_token(connection: HTTPConnection) -> tuple[str | None, bool]:
    """(token, came_from_cookie)."""
    for name in ("session_token", "access_token"):
        token = connection.cookies.get(name)
        if token:
            return token, True
    header = connection.headers.get("authorization") or ""
    if header.startswith("Bearer "):
        return header.removeprefix("Bearer ").strip() or None, False
    return None, False


def origin_allowed(origin: str | None, host: str | None) -> bool:
    """Same-origin, a configured frontend origin, or localhost outside production."""
    if not origin:
        return False
    parsed = urlsplit(origin)
    if not parsed.scheme or not parsed.netloc:
        return False
    if host and parsed.netloc == host:
        return True
    allowed = set(frontend_origins_from_env())
    app_base = (os.getenv("APP_BASE_URL") or "").strip().rstrip("/")
    if app_base:
        allowed.add(app_base)
    if origin.rstrip("/") in allowed:
        return True
    return not is_production_environment() and parsed.hostname in {"localhost", "127.0.0.1"}


def cookie_origin_ok(connection: HTTPConnection) -> bool:
    """False only for a cookie-authenticated socket opened from a foreign origin."""
    _token, from_cookie = session_token(connection)
    if not from_cookie:
        return True
    return origin_allowed(connection.headers.get("origin"), connection.headers.get("host"))
