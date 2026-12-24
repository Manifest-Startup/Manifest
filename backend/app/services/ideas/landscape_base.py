"""Types and small helpers shared by the landscape and its market sources."""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime


@dataclass
class LandscapeItem:
    # product | research | discussion | concept | idea | funding | company | complaint |
    # regulation | patent | market | grant | trial | signal | adoption
    kind: str
    title: str
    source: str
    url: str | None = None
    snippet: str | None = None
    year: int | None = None
    metric: str | None = None
    idea_id: str | None = None
    # Facts a source states about a product, kept apart from ``metric`` so they can be compared.
    image: str | None = None
    screenshot: str | None = None
    price: str | None = None
    rating: str | None = None
    # What a review or a trend is about (the app's name, the article), and a trend's points.
    topic: str | None = None
    series: list[list] | None = None
    # A store listing in full, to see what it never mentions. Not shown.
    listing: str | None = None


@dataclass
class SourceStatus:
    name: str
    ok: bool
    count: int = 0


def _compact(value: int) -> str:
    if value >= 1_000_000:
        return f"{value / 1_000_000:.1f}M".replace(".0M", "M")
    if value >= 1000:
        return f"{value / 1000:.1f}k".replace(".0k", "k")
    return str(value)


def _count(value: int, noun: str) -> str | None:
    """'1 citation', '2.3k stars'; None for zero."""
    if not value:
        return None
    return f"{_compact(value)} {noun}{'' if value == 1 else 's'}"


# Emoji in package and repository descriptions read as noise in a market memo.
_EMOJI = re.compile("[\U0001f000-\U0001faff\u2600-\u27bf\ufe0f\u200d]")


def _clip(value: str | None, length: int = 220) -> str | None:
    if not value:
        return None
    value = re.sub(r"\s+", " ", _EMOJI.sub("", re.sub(r"<[^>]+>", "", value))).strip()
    return value if len(value) <= length else value[: length - 1].rstrip() + "…"


def _year(value: str | None) -> int | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00")).year
    except ValueError:
        return None


def title_case(name: str) -> str:
    """'HILL'S PET NUTRITION LLC' -> "Hill's Pet Nutrition LLC" (str.title() gives "Hill'S")."""
    name = re.sub(r"(?<![\w'’])([a-z])", lambda m: m.group(1).upper(), name.lower())
    return re.sub(r"\b(Llc|Lp|Llp|Plc|Pbc|Usa)\b", lambda m: m.group(1).upper(), name)
