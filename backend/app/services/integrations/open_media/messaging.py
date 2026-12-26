"""Direct messages through Open Media (``/v1/connected/me/conversations``).

Manifest lists only conversations tagged ``context.app = "manifest"`` by
default. Unread counts are cached per Open Media user for a few minutes and
dropped by ``message.created`` / ``conversation.read`` webhooks.
"""

from __future__ import annotations

import re
import threading
from typing import Any
from urllib.parse import quote

from app.services.integrations.open_media import identity, inbox, settings
from app.services.integrations.open_media.client import (
    OpenMediaError,
    get_client,
    idempotency_key,
    person,
    pick,
)
from app.services.integrations.open_media.mail import is_email
from app.services.integrations.open_media.unread import (  # noqa: F401  invalidate_unread is part of this module's API
    UNREAD_TTL_SECONDS,
    UNREAD_WINDOW,
    invalidate_unread,
    unread_key,
)
from app.services.shared.cache import cache_get, cache_set
from app.utils.logger import logger

MAX_BODY_CHARS = 4000


def idea_context(idea_id: str, title: str | None = None) -> dict[str, Any]:
    context: dict[str, Any] = {
        "app": settings.APP_TAG,
        "idea_id": str(idea_id),
        "url": f"{settings.app_origin()}/ideas/{idea_id}",
    }
    if title:
        context["title"] = str(title)[:200]
    return context


def _message(raw: dict[str, Any], conversation_id: str = "") -> dict[str, Any]:
    return {
        "id": str(pick(raw, "id", default="")),
        "conversation_id": str(
            pick(raw, "conversation_id", "conversationId", default=conversation_id)
        ),
        "sender_id": str(pick(raw, "sender_id", "senderId", default="")),
        "body": str(pick(raw, "body", "text", default="")),
        "created_at": pick(raw, "created_at", "createdAt"),
        "reply_to_message_id": pick(raw, "reply_to_message_id", "replyToMessageId"),
    }


def _conversation(raw: dict[str, Any], me: str | None) -> dict[str, Any]:
    members = [person(m) for m in (raw.get("members") or [])]
    other = next((m for m in members if m["id"] and m["id"] != me), None)
    other = other or (members[0] if members else person({}))
    last = pick(raw, "last_message", "lastMessage") or {}
    context = raw.get("context") if isinstance(raw.get("context"), dict) else {}
    return {
        "id": str(pick(raw, "id", default="")),
        "kind": pick(raw, "kind"),
        "title": pick(raw, "title"),
        "context": context,
        "other": other,
        "last_message": _message(last) if last else None,
        "unread_count": int(pick(raw, "unread_count", "unreadCount", default=0) or 0),
        "updated_at": pick(raw, "updated_at", "updatedAt"),
    }


def list_conversations(user_id: str, *, app_only: bool = True) -> list[dict[str, Any]]:
    params = {"app": settings.APP_TAG} if app_only else None
    body = get_client().connected(user_id, "GET", "/conversations", params=params)
    me = identity.om_user_id_for(user_id)
    return [_conversation(c, me) for c in body.get("conversations") or [] if isinstance(c, dict)]


def start_conversation(
    user_id: str, *, handle: str, context: dict[str, Any] | None = None
) -> dict[str, Any]:
    payload: dict[str, Any] = {"handle": handle}
    if context:
        payload["context"] = context
    # Re-uses the existing direct conversation, so a retry cannot create a duplicate.
    body = get_client().connected(user_id, "POST", "/conversations", json=payload, idempotent=True)
    return _conversation(body.get("conversation") or {}, identity.om_user_id_for(user_id))


def find_people(user_id: str, query: str) -> list[dict[str, Any]]:
    """Open Media's new-message search: handles and shown names, without anyone the person blocked."""
    clean = query.strip().lstrip("@")[:40]
    if len(clean) < 2:
        return []
    body = get_client().connected(user_id, "GET", "/people", params={"q": clean})
    return [p for p in body.get("people") or [] if isinstance(p, dict) and p.get("handle")]


_HANDLE = re.compile(r"^[a-z0-9._-]{1,64}$")
_LOOKUP_MAX = 500  # Open Media's limit for one contact lookup


def _saved_handle(card: dict[str, Any]) -> str | None:
    """The Open Media account a contact card already names, if any."""
    refs = [link.get("ref") or {} for link in card.get("links") or [] if isinstance(link, dict)]
    linked = [r.get("handle") for r in refs if r.get("kind") == "open_media"]
    saved = [
        h.get("handle")
        for h in card.get("handles") or []
        if isinstance(h, dict) and h.get("network") == "open_media"
    ]
    for raw in linked + saved:
        handle = str(raw or "").strip().lstrip("@").lower()
        if _HANDLE.match(handle):
            return handle
    return None


def contacts(user_id: str) -> list[dict[str, Any]]:
    """The person's own Open Media contacts by saved name, each with how to reach them:
    ``{id, name, handle?, email?}`` (neither when the card only has a phone number).

    A card without an account is looked up by its email addresses and phone numbers; Open Media
    answers only with exact matches from people who allow it. Nothing here is stored.
    """
    body = get_client().connected(user_id, "GET", "/contacts")
    cards = [c for c in body.get("data") or [] if isinstance(c, dict) and not c.get("self")]
    accounts = _find_accounts(user_id, [c for c in cards if not _saved_handle(c)])
    people: dict[str, dict[str, Any]] = {}
    for index, card in enumerate(cards):
        reachable = [str(v).strip() for v in card.get("emails") or []]
        email = next((e for e in reachable if is_email(e)), None)
        values = reachable + [str(v).strip() for v in card.get("phones") or []]
        handle = _saved_handle(card) or next(
            (accounts[v.lower()] for v in values if v.lower() in accounts), None
        )
        name = " ".join(str(card.get("name") or "").split()) or (handle and f"@{handle}") or email
        if name:
            key = handle or (email or "").lower() or str(card.get("id") or index)
            people.setdefault(key, {"id": key, "name": name, "handle": handle, "email": email})
    return sorted(people.values(), key=lambda p: p["name"].lower())


def _find_accounts(user_id: str, cards: list[dict[str, Any]]) -> dict[str, str]:
    """Open Media handles by the (lower-cased) email address or phone number they were found by."""
    emails = [str(e).strip() for c in cards for e in c.get("emails") or []][:_LOOKUP_MAX]
    phones = [str(p).strip() for c in cards for p in c.get("phones") or []]
    phones = phones[: _LOOKUP_MAX - len(emails)]
    if not emails and not phones:
        return {}
    try:
        matches = get_client().connected(
            user_id,
            "POST",
            "/contacts/discover",
            json={"emails": emails, "phones": phones},
            idempotent=True,
        )
    except OpenMediaError as exc:  # contacts still show, with the accounts already known
        logger.info("[open_media] contact lookup failed: %s", type(exc).__name__)
        return {}
    return {
        str(m["value"]).strip().lower(): str(m["handle"]).lower()
        for m in matches.get("data") or []
        if isinstance(m, dict) and m.get("value") and m.get("handle")
    }


def list_messages(
    user_id: str, conversation_id: str, *, limit: int = 100, before: str | None = None
) -> list[dict[str, Any]]:
    body = get_client().connected(
        user_id,
        "GET",
        f"/conversations/{quote(conversation_id, safe='')}/messages",
        params={"limit": max(1, min(int(limit), 200)), "before": before},
    )
    return [_message(m, conversation_id) for m in body.get("messages") or [] if isinstance(m, dict)]


def send_message(
    user_id: str, conversation_id: str, *, body: str, client_id: str | None = None
) -> dict[str, Any]:
    text = (body or "").strip()
    if not text:
        raise ValueError("Write a message first.")
    if len(text) > MAX_BODY_CHARS:
        raise ValueError(f"Messages can be up to {MAX_BODY_CHARS:,} characters.")
    key = idempotency_key(client_id)
    response = get_client().connected(
        user_id,
        "POST",
        f"/conversations/{quote(conversation_id, safe='')}/messages",
        json={"body": text, "client_id": key},
        headers={"Idempotency-Key": key},
        idempotent=True,
    )
    return _message(response.get("message") or {}, conversation_id)


def existing_conversation_with(user_id: str, handle: str) -> str | None:
    """The id of a direct conversation the person already has with ``handle``, or None.
    Never opens one: a new conversation could show up for the other person."""
    wanted = (handle or "").lstrip("@").lower()
    for conversation in list_conversations(user_id, app_only=False):
        other = conversation.get("other") or {}
        if (
            conversation.get("kind") == "direct"
            and str(other.get("handle") or "").lower() == wanted
        ):
            return conversation["id"] or None
    return None


def save_draft(user_id: str, conversation_id: str, *, body: str, ref: str) -> dict[str, Any]:
    """Saves (or updates, by ``ref``) an unsent draft in Open Media (open-media ADR 0045)."""
    response = get_client().connected(
        user_id,
        "POST",
        f"/conversations/{quote(conversation_id, safe='')}/drafts",
        json={"body": body, "app": settings.APP_TAG, "ref": ref},
        idempotent=True,
    )
    return response.get("draft") or {}


def update_draft(user_id: str, draft_id: str, *, body: str) -> None:
    get_client().connected(
        user_id, "PATCH", f"/drafts/{quote(draft_id, safe='')}", json={"body": body}
    )


def discard_draft(user_id: str, draft_id: str) -> None:
    get_client().connected(user_id, "DELETE", f"/drafts/{quote(draft_id, safe='')}")


def mark_read(user_id: str, conversation_id: str) -> bool:
    get_client().connected(
        user_id, "POST", f"/conversations/{quote(conversation_id, safe='')}/read", idempotent=True
    )
    om_user_id = identity.om_user_id_for(user_id)
    if om_user_id:
        invalidate_unread([om_user_id])
    return True


_unread_locks: dict[str, threading.Lock] = {}
_unread_locks_guard = threading.Lock()


def unread_count(user_id: str) -> int:
    """Unread messages across the whole inbox: chats and email (cached; webhooks invalidate).

    On a miss, concurrent requests for the same person share one inbox fetch.
    """
    om_user_id = identity.om_user_id_for(user_id)
    if not om_user_id:
        return 0
    cached = cache_get(unread_key(om_user_id))
    if isinstance(cached, int):
        return cached
    with _unread_locks_guard:
        if len(_unread_locks) > 10_000:
            _unread_locks.clear()
        lock = _unread_locks.setdefault(om_user_id, threading.Lock())
    with lock:
        cached = cache_get(unread_key(om_user_id))
        if isinstance(cached, int):
            return cached
        # list_inbox caches the count (remember_unread_from_inbox).
        rows = inbox.list_inbox(user_id, limit=UNREAD_WINDOW)
        total = sum(int(c.get("unread_count") or 0) for c in rows[:UNREAD_WINDOW])
        cache_set(unread_key(om_user_id), total, UNREAD_TTL_SECONDS)
        return total


def realtime_token(user_id: str) -> dict[str, Any]:
    """Short-lived Supabase credentials so the browser can subscribe to Realtime."""
    body = get_client().connected(user_id, "POST", "/realtime-token", idempotent=True)
    return {
        "supabase_url": str(pick(body, "supabase_url", "supabaseUrl", default="")),
        "anon_key": str(pick(body, "anon_key", "anonKey", default="")),
        "access_token": str(pick(body, "access_token", "accessToken", default="")),
        "expires_at": pick(body, "expires_at", "expiresAt"),
        "om_user_id": identity.om_user_id_for(user_id),
    }
