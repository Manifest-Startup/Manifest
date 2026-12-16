"""The person's provisional patent drafts: one per idea, stored in ``ideas.provisional_patent``."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Any

from app.services.documents.legacy_templates import without_template

SUMMARY_CHARS = 280


@dataclass(frozen=True)
class PatentDraft:
    patent_id: str  # the idea's id: each idea has at most one draft
    title: str
    description: str | None
    created_at: datetime


def _summary(text: str) -> str | None:
    """The draft's first paragraph of prose, without Markdown headings, cut to a preview."""
    for block in text.split("\n\n"):
        line = " ".join(
            part.strip()
            for part in block.splitlines()
            if part.strip() and not part.lstrip().startswith("#")
        )
        if line:
            return line if len(line) <= SUMMARY_CHARS else line[: SUMMARY_CHARS - 1].rstrip() + "…"
    return None


def _when(value: Any) -> datetime:
    if isinstance(value, datetime):
        return value
    return datetime.fromisoformat(str(value).replace("Z", "+00:00"))


def list_patent_drafts(db: Any, user_id: str) -> list[PatentDraft]:
    """Every idea of this person's that has a patent draft, most recently changed first."""
    rows = (
        db.table("ideas")
        .select("idea_id, title, provisional_patent, created_at, updated_at")
        .eq("user_id", user_id)
        .order("updated_at", desc=True)
        .execute()
        .data
        or []
    )
    drafts = []
    for row in rows:
        text = without_template("provisional_patent", row.get("provisional_patent"))
        if not text or not text.strip():
            continue
        drafts.append(
            PatentDraft(
                patent_id=str(row["idea_id"]),
                title=(row.get("title") or "").strip() or "Untitled idea",
                description=_summary(text),
                created_at=_when(row.get("updated_at") or row["created_at"]),
            )
        )
    return drafts
