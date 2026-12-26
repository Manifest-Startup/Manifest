"""Who Manifest may start a direct message with: the person's own contact list.

A direct message on Open Media lands in a personal inbox. Manifest (and any agent acting for
the person) starts one only with someone who is the person's customer or agreed to hear from
them, and only when the person put them on their contact list, one at a time, saying which.
Someone who already wrote to the person in a direct conversation can be answered there.
A person writing by hand in Manifest's own app isn't held to the list
(``current_user.made_by_hand``): they pick one person at a time, as in Open Media itself.
Everyone else is reached another way (a company's published email) or not at all: no
handles from bought or scraped lists, no handles passed in bulk.

The list is kept as facts (``person:@handle —outreach_consent→ customer``) written only by
``add``/``remove`` here, with ``source_type = "contact_list"``. A correction, a reply or a
model can't put someone on it: ``knowledge.correct`` refuses this predicate and facts from
any other source don't count.
"""

from __future__ import annotations

from typing import Any

from app.services.goals import knowledge, store
from app.services.integrations.open_media import identity, messaging

PREDICATE = "outreach_consent"
SOURCE = "contact_list"
BASES = {
    "customer": "is your customer",
    "opted_in": "agreed to hear from you",
}
REMOVED = "removed"
MAX_NOTE = 300

RULE = (
    "Manifest only starts direct messages with people on your contact list: your customers "
    "and people who agreed to hear from you."
)


class ConsentError(ValueError):
    pass


def _handle(raw: Any) -> str:
    handle = str(raw or "").strip().lstrip("@").lower()
    if not handle or len(handle) > 64 or any(c.isspace() for c in handle):
        raise ConsentError(f"'{raw}' isn't an Open Media handle.")
    return handle


def not_allowed(handle: str) -> str:
    return (
        f"@{handle} isn't on your contact list. {RULE} Add them once they are your customer "
        "or have said they're happy to hear from you; to reach a company, use its published "
        "email instead."
    )


def _current(db: Any, user_id: str, handle: str) -> list[dict[str, Any]]:
    return [
        f
        for f in knowledge.facts_about(db, user_id, "person", handle)
        if f.get("predicate") == PREDICATE
    ]


def _set(db: Any, user_id: str, handle: str, value: str, note: str) -> dict[str, Any]:
    old = _current(db, user_id, handle)
    new = knowledge.record(
        db,
        user_id,
        subject_type="person",
        subject_key=handle,
        predicate=PREDICATE,
        value=value,
        kind="stated_by_user",
        source_type=SOURCE,
        source_ref=(note or "added by the person")[:MAX_NOTE],
        extraction="explicit",
    )
    for fact in old:
        store.cas_update(
            db,
            store.FACTS,
            fact["id"],
            {"status": "current"},
            {"status": "superseded", "superseded_by": new["id"]},
        )
    return new


def _entry(fact: dict[str, Any]) -> dict[str, Any]:
    return {
        "handle": str(fact["subject_key"]).lstrip("@"),
        "basis": fact["object_value"],
        "note": fact.get("source_ref") or "",
        "added_at": fact.get("created_at"),
    }


def add(db: Any, user_id: str, handle: Any, *, basis: str, note: str = "") -> dict[str, Any]:
    """Put one person on the contact list, saying why: they're a customer or they opted in."""
    clean = _handle(handle)
    if basis not in BASES:
        raise ConsentError(
            "Say why they can be messaged: customer (they're your customer) or opted_in "
            "(they agreed to hear from you)."
        )
    for fact in _current(db, user_id, clean):
        if fact.get("source_type") == SOURCE and fact["object_value"] == basis:
            return _entry(fact)
    return _entry(_set(db, user_id, clean, basis, note))


def remove(db: Any, user_id: str, handle: Any) -> bool:
    """Take someone off the list (history is kept). True if they were on it."""
    clean = _handle(handle)
    if not on_list(db, user_id, clean):
        return False
    _set(db, user_id, clean, REMOVED, "removed by the person")
    return True


def contacts(db: Any, user_id: str) -> list[dict[str, Any]]:
    rows = store.select(
        db, store.FACTS, order="created_at", user_id=user_id, predicate=PREDICATE, status="current"
    )
    return [
        _entry(f) for f in rows if f.get("source_type") == SOURCE and f["object_value"] in BASES
    ]


def on_list(db: Any, user_id: str, handle: Any) -> bool:
    clean = _handle(handle)
    return any(
        f.get("source_type") == SOURCE and f["object_value"] in BASES
        for f in _current(db, user_id, clean)
    )


def wrote_first(user_id: str, handle: str) -> bool:
    """True if ``handle`` has written to the person in a direct conversation they share."""
    conversation_id = messaging.existing_conversation_with(user_id, handle)
    if not conversation_id:
        return False
    me = identity.om_user_id_for(user_id)
    return any(
        m.get("sender_id") and m["sender_id"] != me
        for m in messaging.list_messages(user_id, conversation_id, limit=200)
    )


def may_message(db: Any, user_id: str, handle: Any) -> bool:
    clean = _handle(handle)
    return on_list(db, user_id, clean) or wrote_first(user_id, clean)


def require(db: Any, user_id: str, handle: Any) -> str:
    """The clean handle if the person may start a direct message with it; else ConsentError."""
    clean = _handle(handle)
    if not may_message(db, user_id, clean):
        raise ConsentError(not_allowed(clean))
    return clean


def require_listed(db: Any, user_id: str, handles: list[str]) -> None:
    """Standing approvals cover only people on the contact list, never a raw list of handles."""
    missing = [h for h in (_handle(x) for x in handles) if not on_list(db, user_id, h)]
    if missing:
        raise ConsentError(
            f"{', '.join('@' + h for h in missing)} "
            f"{'is' if len(missing) == 1 else 'are'} not on your contact list. {RULE}"
        )
