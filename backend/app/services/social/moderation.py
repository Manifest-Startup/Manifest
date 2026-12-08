"""Report and block for user-generated content (App Store Guideline 1.2).

A person can report a reel, comment, conversation, idea or user, and block an author. Blocked
ids are opaque text (a Manifest user id, an Open Media author id or an Open Media conversation
id) and are filtered out of what that person is shown. Reports are kept for the operator to
review; each one is also logged so it shows up in the service logs straight away.
"""

from __future__ import annotations

from app.db.database import get_db_connection
from app.utils.logger import logger

REPORT_KINDS = frozenset({"reel", "comment", "conversation", "idea", "user"})
_MAX_ID = 200


def _clean_id(value: str | None) -> str:
    text = (value or "").strip()
    if not text or len(text) > _MAX_ID:
        raise ValueError("A valid id is required.")
    return text


def report_content(
    reporter_user_id: str, kind: str, target_id: str, author_id: str | None = None, reason: str = ""
) -> None:
    """Store a report for the operator to review."""
    if kind not in REPORT_KINDS:
        raise ValueError("Unknown report kind.")
    target = _clean_id(target_id)
    author = (author_id or "").strip()[:_MAX_ID] or None
    note = (reason or "").strip()[:1000]
    with get_db_connection() as conn, conn.cursor() as cur:
        cur.execute(
            "INSERT INTO content_reports (reporter_user_id, kind, target_id, author_id, reason) "
            "VALUES (%s, %s, %s, %s, %s)",
            (reporter_user_id, kind, target, author, note),
        )
        conn.commit()
    logger.warning(
        "[moderation] content reported",
        extra={"enduser.id": reporter_user_id, "report.kind": kind, "report.target_id": target},
    )


def block(blocker_user_id: str, blocked_id: str, label: str = "") -> None:
    blocked = _clean_id(blocked_id)
    if blocked == blocker_user_id:
        raise ValueError("You can't block yourself.")
    with get_db_connection() as conn, conn.cursor() as cur:
        cur.execute(
            "INSERT INTO user_blocks (blocker_user_id, blocked_id, label) VALUES (%s, %s, %s) "
            "ON CONFLICT (blocker_user_id, blocked_id) DO NOTHING",
            (blocker_user_id, blocked, (label or "").strip()[:200]),
        )
        conn.commit()


def unblock(blocker_user_id: str, blocked_id: str) -> None:
    with get_db_connection() as conn, conn.cursor() as cur:
        cur.execute(
            "DELETE FROM user_blocks WHERE blocker_user_id = %s AND blocked_id = %s",
            (blocker_user_id, _clean_id(blocked_id)),
        )
        conn.commit()


def blocked_ids(user_id: str | None) -> frozenset[str]:
    """Ids this person has blocked. Never raises: feeds must keep working if this fails."""
    if not user_id:
        return frozenset()
    try:
        with get_db_connection() as conn, conn.cursor() as cur:
            cur.execute("SELECT blocked_id FROM user_blocks WHERE blocker_user_id = %s", (user_id,))
            rows = cur.fetchall() or []
    except Exception:
        logger.warning("[moderation] block list unavailable", exc_info=True)
        return frozenset()
    return frozenset(
        str(r[0] if isinstance(r, tuple | list) else r.get("blocked_id")) for r in rows
    )
