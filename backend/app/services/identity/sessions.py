import os
import threading
import time
import uuid
from collections import OrderedDict
from datetime import datetime, timedelta, timezone

from app.db.database import get_db_connection, get_db_read_connection
from app.utils.logger import logger
from fastapi import Request

SESSION_TTL_DAYS = 7
# Idle timeout: a session is revoked when it has not been touched for N seconds.
# 24 h matches our SOC 2 commitment for "low-risk operations" sessions.
SESSION_IDLE_TIMEOUT_SECONDS = int(os.getenv("SESSION_IDLE_TIMEOUT_SECONDS", str(24 * 60 * 60)))
# Maximum concurrent active sessions per user. Oldest sessions are revoked
# when a new login pushes the user over this cap.
SESSION_CONCURRENCY_CAP = int(os.getenv("SESSION_CONCURRENCY_CAP", "10"))

# Manifest CLI sessions (ADR 0003) are browser-approved, longer-lived and labelled.
# The label is stored in ``user_agent`` (no schema change) and never overwritten.
CLI_SESSION_LABEL_PREFIX = "Manifest CLI · "
AGENT_SESSION_LABEL_PREFIX = "AI agent · "  # ADR 0004: OAuth-connected agents (MCP)
CLI_SESSION_TTL_DAYS = int(os.getenv("CLI_SESSION_TTL_DAYS", "30"))
CLI_SESSION_IDLE_TIMEOUT_SECONDS = int(
    os.getenv("CLI_SESSION_IDLE_TIMEOUT_SECONDS", str(14 * 24 * 60 * 60))
)


def session_kind(user_agent: object) -> str:
    """``cli`` for a Manifest CLI session, ``agent`` for an AI agent, otherwise ``browser``."""
    if isinstance(user_agent, str) and user_agent.startswith(CLI_SESSION_LABEL_PREFIX):
        return "cli"
    if isinstance(user_agent, str) and user_agent.startswith(AGENT_SESSION_LABEL_PREFIX):
        return "agent"
    return "browser"


def _request_meta(request: Request | None) -> tuple[str | None, str | None]:
    if request is None:
        return None, None
    client = getattr(request, "client", None)
    request_ip = getattr(client, "host", None) if client else None
    user_agent = request.headers.get("user-agent")
    return request_ip, user_agent


def _enforce_concurrency_cap(cur, user_id: str) -> int:
    """Revoke the oldest active sessions until the user is at-or-below the cap."""
    cur.execute(
        """
        SELECT session_id FROM user_sessions
        WHERE user_id = %s AND revoked_at IS NULL AND expires_at > NOW()
        ORDER BY last_seen_at DESC NULLS LAST, created_at DESC
        OFFSET %s
        """,
        (user_id, SESSION_CONCURRENCY_CAP - 1),
    )
    over_cap = cur.fetchall() or []
    if not over_cap:
        return 0
    for row in over_cap:
        invalidate_session_auth(session_id=str(row["session_id"]))
    cur.execute(
        """
        UPDATE user_sessions SET revoked_at = NOW()
        WHERE session_id = ANY(%s::uuid[])
        """,
        ([row["session_id"] for row in over_cap],),
    )
    return cur.rowcount or 0


def create_user_session(
    user_id: str,
    request: Request | None,
    *,
    ttl_days: int = SESSION_TTL_DAYS,
    label: str | None = None,
) -> str:
    """Insert a ``user_sessions`` row. ``label`` replaces the user agent (CLI sessions)."""
    session_id = str(uuid.uuid4())
    request_ip, user_agent = _request_meta(request)
    if label:
        user_agent = label
    expires_at = datetime.now(timezone.utc) + timedelta(days=ttl_days)
    try:
        with get_db_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO user_sessions (
                        session_id, user_id, created_at, expires_at, revoked_at,
                        last_seen_at, request_ip, user_agent
                    )
                    VALUES (%s, %s, NOW(), %s, NULL, NOW(), %s, %s)
                    """,
                    (session_id, user_id, expires_at, request_ip, user_agent),
                )
                pruned = _enforce_concurrency_cap(cur, user_id)
                if pruned:
                    logger.info(
                        "[session_service] Pruned %s oldest sessions for user=%s (cap=%s)",
                        pruned,
                        user_id,
                        SESSION_CONCURRENCY_CAP,
                    )
            conn.commit()
    except Exception as exc:
        logger.warning("[session_service] Failed to persist session %s: %s", session_id, exc)
    return session_id


def is_session_active(
    session_id: str, user_id: str, idle_timeout_seconds: int | None = None
) -> bool:
    idle_limit = idle_timeout_seconds or SESSION_IDLE_TIMEOUT_SECONDS
    try:
        with get_db_connection() as conn, conn.cursor() as cur:
            cur.execute(
                """
                    SELECT last_seen_at, created_at
                    FROM user_sessions
                    WHERE session_id = %s
                      AND user_id = %s
                      AND revoked_at IS NULL
                      AND expires_at > NOW()
                    """,
                (session_id, user_id),
            )
            row = cur.fetchone()
            if not row:
                return False
            # Idle-timeout enforcement (SEC-016).
            last_seen = row.get("last_seen_at") or row.get("created_at")
            if last_seen is not None:
                if last_seen.tzinfo is None:
                    last_seen = last_seen.replace(tzinfo=timezone.utc)
                age = (datetime.now(timezone.utc) - last_seen).total_seconds()
                if age > idle_limit:
                    # Auto-revoke the idle session so the next request
                    # also bounces and audit logs reflect the timeout.
                    cur.execute(
                        "UPDATE user_sessions SET revoked_at = NOW() WHERE session_id = %s",
                        (session_id,),
                    )
                    conn.commit()
                    invalidate_session_auth(session_id=session_id)
                    return False
            return True
    except Exception as exc:
        logger.warning("[session_service] Session validation fallback for %s: %s", session_id, exc)
        return True


# --- One-round-trip auth with a short in-process cache ------------------------
# Every authenticated request used to open three or four connections (session row,
# users.disabled_at, the throttled touch, the RBAC user row), each wrapped in
# BEGIN/COMMIT. ``load_session_auth`` reads the live session joined with its user in
# one autocommit SELECT, and the result is kept for up to AUTH_CACHE_TTL_SECONDS
# (capped at 30 s) per session id.
#
# Revocation latency: this process drops an entry the moment it revokes a session,
# disables a user or changes a role (``invalidate_session_auth``). Another process
# (another Render instance or worker) may keep honouring a revoked session, a
# disabled account or an old role for at most AUTH_CACHE_TTL_SECONDS. The idle
# timeout is checked when the row is loaded, so it can overrun by the same window.
AUTH_CACHE_TTL_SECONDS = min(30.0, max(0.0, float(os.getenv("AUTH_CACHE_TTL_SECONDS", "30"))))
AUTH_CACHE_MAX_ENTRIES = 4096
_auth_cache: "OrderedDict[str, tuple[float, str, dict]]" = OrderedDict()
_auth_cache_lock = threading.Lock()

_AUTH_USER_COLUMNS = """
    u.user_id IS NOT NULL AS user_found,
    u.disabled_at,
    COALESCE(u.is_admin, FALSE) AS is_admin,
    COALESCE(u.is_guest, FALSE) AS is_guest,
    COALESCE(u.role, '') AS role,
    u.sso_tenant_id
"""


def _auth_cache_key(session_id: str | None, user_id: str) -> str:
    return f"s:{session_id}" if session_id else f"u:{user_id}"


def cached_session_auth(session_id: str | None, user_id: str) -> dict | None:
    """The cached auth row for this session (or sessionless user), if still fresh."""
    if AUTH_CACHE_TTL_SECONDS <= 0:
        return None
    key = _auth_cache_key(session_id, user_id)
    with _auth_cache_lock:
        entry = _auth_cache.get(key)
        if entry is None:
            return None
        expires, owner, row = entry
        if owner != user_id or time.monotonic() >= expires:
            _auth_cache.pop(key, None)
            return None
        _auth_cache.move_to_end(key)
        return row


def remember_session_auth(session_id: str | None, user_id: str, row: dict) -> None:
    if AUTH_CACHE_TTL_SECONDS <= 0:
        return
    key = _auth_cache_key(session_id, user_id)
    with _auth_cache_lock:
        _auth_cache[key] = (time.monotonic() + AUTH_CACHE_TTL_SECONDS, user_id, row)
        _auth_cache.move_to_end(key)
        while len(_auth_cache) > AUTH_CACHE_MAX_ENTRIES:
            _auth_cache.popitem(last=False)


def invalidate_session_auth(*, session_id: str | None = None, user_id: str | None = None) -> None:
    """Forget cached auth for a session, or for every session of a user."""
    with _auth_cache_lock:
        if session_id:
            _auth_cache.pop(f"s:{session_id}", None)
        if user_id:
            _auth_cache.pop(f"u:{user_id}", None)
            for key in [k for k, v in _auth_cache.items() if v[1] == str(user_id)]:
                _auth_cache.pop(key, None)


def _reset_auth_cache_for_tests() -> None:
    with _auth_cache_lock:
        _auth_cache.clear()


def _idle_seconds(row: dict) -> float | None:
    last_seen = row.get("last_seen_at") or row.get("created_at")
    if last_seen is None:
        return None
    if last_seen.tzinfo is None:
        last_seen = last_seen.replace(tzinfo=timezone.utc)
    return (datetime.now(timezone.utc) - last_seen).total_seconds()


def load_session_auth(
    session_id: str, user_id: str, idle_timeout_seconds: int | None = None
) -> dict | None:
    """The live session joined with its user, in one autocommit round trip.

    Returns None when the session is revoked, expired or idle too long (an idle
    session is revoked on the spot, as ``is_session_active`` does). The row carries
    ``disabled_at`` and the RBAC columns ``resolve_principal`` needs. Database errors
    propagate, so the caller can fall back to the separate checks.
    """
    idle_limit = idle_timeout_seconds or SESSION_IDLE_TIMEOUT_SECONDS
    with get_db_read_connection() as conn, conn.cursor() as cur:
        cur.execute(
            f"""
            SELECT s.last_seen_at, s.created_at, s.request_ip, s.user_agent,
                   {_AUTH_USER_COLUMNS}
            FROM user_sessions s
            LEFT JOIN users u ON u.user_id = s.user_id
            WHERE s.session_id = %s
              AND s.user_id = %s
              AND s.revoked_at IS NULL
              AND s.expires_at > NOW()
            """,
            (session_id, user_id),
        )
        row = cur.fetchone()
        if not row:
            return None
        row = dict(row)
        age = _idle_seconds(row)
        if age is not None and age > idle_limit:
            # Idle-timeout enforcement (SEC-016); autocommit makes this stick.
            cur.execute(
                "UPDATE user_sessions SET revoked_at = NOW() WHERE session_id = %s",
                (session_id,),
            )
            invalidate_session_auth(session_id=session_id)
            return None
    return row


def load_user_auth(user_id: str) -> dict:
    """``disabled_at`` and the RBAC columns for a token without a session id (one read)."""
    with get_db_read_connection() as conn, conn.cursor() as cur:
        cur.execute(
            f"""
            SELECT {_AUTH_USER_COLUMNS}
            FROM users u WHERE u.user_id = %s
            """,
            (user_id,),
        )
        row = cur.fetchone()
    return dict(row) if row else {"user_found": False}


# Idle-timeout precision is traded for far fewer writes; keep this well
# below SESSION_IDLE_TIMEOUT_SECONDS.
TOUCH_INTERVAL_SECONDS = 60
_recent_touches: dict[str, tuple[float, tuple]] = {}


def touch_session(
    session_id: str | None, request: Request | None, *, keep_user_agent: bool = False
) -> None:
    """Record activity. ``keep_user_agent`` keeps a CLI session's label in place.

    Throttled per process: the row is rewritten at most once per
    ``TOUCH_INTERVAL_SECONDS`` unless the IP or user agent changed, so busy
    pages don't rewrite (and lock) the same session row on every request.
    """
    if not session_id:
        return
    request_ip, user_agent = _request_meta(request)
    if keep_user_agent:
        user_agent = None
    now = time.monotonic()
    fingerprint = (request_ip, user_agent)
    recent = _recent_touches.get(session_id)
    if recent and recent[1] == fingerprint and now - recent[0] < TOUCH_INTERVAL_SECONDS:
        return
    if len(_recent_touches) > 10_000:
        _recent_touches.clear()
    _recent_touches[session_id] = (now, fingerprint)
    try:
        with get_db_read_connection() as conn, conn.cursor() as cur:
            # One autocommit statement: update the row and return the values it
            # had before (for IP/UA anomaly auditing), instead of SELECT + UPDATE
            # inside BEGIN/COMMIT.
            cur.execute(
                """
                WITH prior AS (
                    SELECT session_id, request_ip, user_agent
                    FROM user_sessions WHERE session_id = %s
                    FOR UPDATE
                )
                UPDATE user_sessions s
                SET last_seen_at = NOW(),
                    request_ip = COALESCE(%s, s.request_ip),
                    user_agent = COALESCE(%s, s.user_agent)
                FROM prior
                WHERE s.session_id = prior.session_id
                RETURNING prior.request_ip AS request_ip, prior.user_agent AS user_agent
                """,
                (session_id, request_ip, user_agent),
            )
            prior = cur.fetchone() or {}
        # Anomaly emit happens outside the DB transaction so it's never blocking.
        if prior:
            prior_ip = prior.get("request_ip")
            prior_ua = prior.get("user_agent")
            try:
                if request_ip and prior_ip and str(prior_ip) != str(request_ip):
                    from app.services.compliance.security_audit import record_security_event

                    record_security_event(
                        "session_ip_change",
                        session_id=session_id,
                        request_ip=request_ip,
                        action="session_use",
                        target_type="session",
                        target_id=str(session_id),
                        outcome="success",
                        user_agent=user_agent,
                        metadata={"previous_ip": str(prior_ip)},
                    )
                if user_agent and prior_ua and prior_ua != user_agent:
                    from app.services.compliance.security_audit import record_security_event

                    record_security_event(
                        "session_user_agent_change",
                        session_id=session_id,
                        request_ip=request_ip,
                        action="session_use",
                        target_type="session",
                        target_id=str(session_id),
                        outcome="success",
                        user_agent=user_agent,
                        metadata={"previous_user_agent": prior_ua[:200]},
                    )
            except Exception as exc:  # pragma: no cover - audit best-effort
                logger.debug("[session_service] anomaly emit failed: %s", exc)
    except Exception as exc:
        logger.debug("[session_service] Failed to touch session %s: %s", session_id, exc)


def revoke_session(session_id: str, user_id: str) -> bool:
    try:
        with get_db_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE user_sessions
                    SET revoked_at = NOW()
                    WHERE session_id = %s AND user_id = %s AND revoked_at IS NULL
                    """,
                    (session_id, user_id),
                )
                updated = cur.rowcount > 0
            conn.commit()
        invalidate_session_auth(session_id=session_id)
        if updated:
            try:
                from app.security.step_up import revoke_step_up_for_session

                revoke_step_up_for_session(session_id)
            except Exception as exc:  # the session is revoked; a stale grant expires in 5 min
                logger.warning(
                    "[session_service] Could not clear step-up for revoked session %s: %s",
                    session_id,
                    type(exc).__name__,
                )
        return updated
    except Exception as exc:
        logger.warning("[session_service] Failed to revoke session %s: %s", session_id, exc)
        return False


def revoke_all_other_sessions(user_id: str, keep_session_id: str | None) -> int:
    try:
        with get_db_connection() as conn:
            with conn.cursor() as cur:
                if keep_session_id:
                    cur.execute(
                        """
                        UPDATE user_sessions
                        SET revoked_at = NOW()
                        WHERE user_id = %s
                          AND session_id <> %s
                          AND revoked_at IS NULL
                        """,
                        (user_id, keep_session_id),
                    )
                else:
                    cur.execute(
                        """
                        UPDATE user_sessions
                        SET revoked_at = NOW()
                        WHERE user_id = %s
                          AND revoked_at IS NULL
                        """,
                        (user_id,),
                    )
                revoked = cur.rowcount
            conn.commit()
        keep = cached_session_auth(keep_session_id, user_id) if keep_session_id else None
        invalidate_session_auth(user_id=user_id)
        if keep is not None:
            remember_session_auth(keep_session_id, user_id, keep)
        return revoked
    except Exception as exc:
        logger.warning("[session_service] Failed to revoke other sessions for %s: %s", user_id, exc)
        return 0


def revoke_all_sessions(user_id: str) -> int:
    """Force-logout every active session for a user.

    Called on password reset, MFA reset, role change, or admin action so a
    compromised credential can be fully invalidated in one call.
    """
    return revoke_all_other_sessions(user_id, keep_session_id=None)


def list_user_sessions(user_id: str, current_session_id: str | None) -> list[dict[str, object]]:
    try:
        with get_db_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT session_id, created_at, expires_at, revoked_at, last_seen_at, request_ip, user_agent
                    FROM user_sessions
                    WHERE user_id = %s
                    ORDER BY created_at DESC
                    LIMIT 20
                    """,
                    (user_id,),
                )
                rows = cur.fetchall() or []
        result: list[dict[str, object]] = []
        for row in rows:
            session_id = str(row.get("session_id") or "")
            result.append(
                {
                    "session_id": session_id,
                    "created_at": row.get("created_at"),
                    "expires_at": row.get("expires_at"),
                    "revoked_at": row.get("revoked_at"),
                    "last_seen_at": row.get("last_seen_at"),
                    "request_ip": row.get("request_ip"),
                    "user_agent": row.get("user_agent"),
                    "kind": session_kind(row.get("user_agent")),
                    "current": current_session_id == session_id,
                }
            )
        return result
    except Exception as exc:
        logger.warning("[session_service] Failed to list sessions for %s: %s", user_id, exc)
        return []
