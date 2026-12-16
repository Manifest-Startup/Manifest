"""The Messages badge's unread count, cached per Open Media person; webhooks invalidate it.

Kept apart from ``messaging`` and ``inbox`` so both can use it without importing each other.
"""

from __future__ import annotations

from typing import Any

from app.services.integrations.open_media import identity
from app.services.shared.cache import cache_delete, cache_set

UNREAD_TTL_SECONDS = 300


def unread_key(om_user_id: str) -> str:
    return f"open_media:unread:{om_user_id}"


def invalidate_unread(om_user_ids: list[str]) -> None:
    for om_user_id in om_user_ids:
        if om_user_id:
            cache_delete(unread_key(str(om_user_id)))


# The badge counts unread messages over the newest UNREAD_WINDOW conversations.
UNREAD_WINDOW = 200


def remember_unread_from_inbox(
    user_id: str, conversations: list[dict[str, Any]], limit: int
) -> None:
    """Cache the unread count from an inbox page that already covers the badge's window.

    The app loads the inbox and the badge together; when that page holds the newest
    UNREAD_WINDOW conversations (or the whole inbox), the badge needs no fetch of its own.
    """
    if limit < UNREAD_WINDOW and len(conversations) >= limit:
        return  # a partial page: the sum would undercount
    om_user_id = identity.om_user_id_for(user_id)
    if not om_user_id:
        return
    total = sum(int(c.get("unread_count") or 0) for c in conversations[:UNREAD_WINDOW])
    cache_set(unread_key(om_user_id), total, UNREAD_TTL_SECONDS)
