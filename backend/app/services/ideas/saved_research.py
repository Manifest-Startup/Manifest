"""Market research kept with its idea, so it is done once and only again when the idea changes."""

from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone
from typing import Any

from app.services.ideas.landscape import STOPWORDS, plain_text
from app.utils.logger import logger

TABLE = "idea_market_research"
KEEP = timedelta(days=30)
RETRY_AI = timedelta(hours=1)  # after AI failed to read it


def _words(note: str) -> set[str]:
    """The words that say what the idea is. Swapping one ("bakeries" for "dentists") makes it another
    idea; punctuation and words like "the" don't."""
    return set(re.findall(r"\w+", plain_text(note).lower())) - STOPWORDS


def load(db: Any, idea_id: str, note: str, *, ai: bool, agent: bool) -> dict[str, Any] | None:
    """The saved research if it still fits ``note`` and what AI can now do, else None."""
    try:
        rows = (
            db.table(TABLE).select("note, research").eq("idea_id", idea_id).limit(1).execute()
        ).data or []
        if not rows:
            return None
        research = rows[0]["research"]
        age = datetime.now(timezone.utc) - datetime.fromisoformat(research["at"])
        if _words(rows[0]["note"]) != _words(note) or age > KEEP:
            return None
        if research["problem"]:
            return research if age < RETRY_AI and research["agent"] == agent else None
        if ai and not research["ai"]:  # done before the person had a key or an agent
            return None
        return research if _still_published(db, research) else None
    except Exception as exc:  # noqa: BLE001 - research again rather than show nothing
        logger.warning("[market_research] load failed: %s", type(exc).__name__)
        return None


def _still_published(db: Any, research: dict[str, Any]) -> bool:
    """Other founders' ideas in it must still be public."""
    ids = {item["idea_id"] for item in research["found"]["items"] if item.get("idea_id")}
    if not ids:
        return True
    rows = (
        db.table("ideas")
        .select("idea_id")
        .in_("idea_id", sorted(ids))
        .eq("is_published", True)
        .execute()
    ).data or []
    return {str(row["idea_id"]) for row in rows} == ids


def save(db: Any, idea_id: str, note: str, research: dict[str, Any]) -> None:
    now = datetime.now(timezone.utc).isoformat()
    row = {
        "idea_id": idea_id,
        "note": note,
        "research": {**research, "at": now},
        "updated_at": now,
    }
    try:
        db.table(TABLE).upsert(row, on_conflict="idea_id").execute()
    except Exception as exc:  # noqa: BLE001 - the person still gets the answer they waited for
        logger.warning("[market_research] save failed: %s", type(exc).__name__)
