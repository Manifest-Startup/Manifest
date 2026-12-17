"""Types and small helpers shared by the landscape and its market sources."""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime


@dataclass
class LandscapeItem:
    # product | research | discussion | concept | idea | funding | company | complaint |
    # regulation | patent | market
    kind: str
    title: str
    source: str
    url: str | None = None
    snippet: str | None = None
    year: int | None = None
    metric: str | None = None
    idea_id: str | None = None


@dataclass
class SourceStatus:
    name: str
    ok: bool
    count: int = 0


def _compact(value: int) -> str:
    if value >= 1000:
        return f"{value / 1000:.1f}k".replace(".0k", "k")
    return str(value)


def _count(value: int, noun: str) -> str | None:
    """'1 citation', '2.3k stars'; None for zero."""
    if not value:
        return None
    return f"{_compact(value)} {noun}{'' if value == 1 else 's'}"


def _clip(value: str | None, length: int = 220) -> str | None:
    if not value:
        return None
    value = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", value)).strip()
    return value if len(value) <= length else value[: length - 1].rstrip() + "…"


def _year(value: str | None) -> int | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00")).year
    except ValueError:
        return None
