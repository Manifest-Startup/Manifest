"""Market sources for the idea landscape: the evidence a seasoned founder checks first.

Each fetcher asks one free public source and returns cited ``LandscapeItem``s:

- App Store (Apple's Search API): competing apps with ratings, rating counts and price.
- App Store reviews (Apple's review feed): what users of those apps complain about.
- SEC EDGAR full-text search: companies that offered shares through equity crowdfunding
  (Form C), filed to go public (S-1) or report on the space as a public company (10-K).
- Federal Register: final and proposed US rules that mention the idea.
- Wayback Machine: when a competitor's web address was first archived (added to its result;
  a reused domain can predate the product).
- US Census County Business Patterns: how many US businesses and jobs are in the closest
  industry. Needs ``CENSUS_API_KEY`` (free); skipped without one.
- USPTO PatentsView: recent patents on the idea. Needs ``PATENTSVIEW_API_KEY`` (free);
  skipped without one.

Hosts are fixed and no person's data is sent: only the search words taken from the note.
"""

from __future__ import annotations

import asyncio
import os
import re
from datetime import date
from urllib.parse import urlparse

import httpx
from app.services.ideas.landscape_base import LandscapeItem, _clip, _compact, _count, _year
from app.utils.logger import logger

# SEC asks automated clients to name themselves and give a contact address.
SEC_USER_AGENT = "Anyfound Inc. Manifest hello@manifeststartup.com"
WAYBACK_LOOKUPS = 5
WAYBACK_BUDGET_SECONDS = 4.0
REVIEW_APPS = 2
REVIEWS_PER_APP = 2

_SEC_FORMS = {
    "C": ("funding", "Equity crowdfunding offering (Form C, {year}) referencing “{phrase}”."),
    "S-1": ("company", "IPO registration statement (S-1, {year}) referencing “{phrase}”."),
    "10-K": ("company", "Public company; its {year} annual report (10-K) references “{phrase}”."),
}


def _phrase(query: str) -> str:
    """The search as one exact phrase: phrase search keeps keyword sources precise."""
    return " ".join(query.split()[:3])


def _first_sentence(text: str | None, limit: int = 160) -> str | None:
    if not text:
        return None
    return _clip(re.split(r"(?<=[.!?])\s", text.strip(), maxsplit=1)[0], limit)


# ------------------------------- App Store ---------------------------------


async def app_store(client: httpx.AsyncClient, query: str) -> list[LandscapeItem]:
    response = await client.get(
        "https://itunes.apple.com/search",
        params={"term": query, "entity": "software", "limit": 12, "country": "us"},
    )
    response.raise_for_status()
    items = []
    for app in response.json().get("results", []):
        rating = app.get("averageUserRating")
        ratings = int(app.get("userRatingCount") or 0)
        price = app.get("formattedPrice") or ("Free" if not app.get("price") else None)
        traction = (
            f"{float(rating):.1f}★ from {_compact(ratings)} ratings" if rating and ratings else None
        )
        seller = app.get("sellerName") or app.get("artistName")
        about = _first_sentence(app.get("description"))
        items.append(
            LandscapeItem(
                kind="product",
                title=app.get("trackName") or "App",
                source="App Store",
                url=app.get("trackViewUrl"),
                snippet=" · ".join(x for x in (seller, about) if x) or None,
                year=_year(app.get("releaseDate")),
                metric=" · ".join(x for x in (traction, price) if x) or None,
            )
        )
    return items


_APP_ID = re.compile(r"/id(\d+)")


def _rating_count(app: LandscapeItem) -> float:
    match = re.search(r"from ([\d.]+)(k?) ratings", app.metric or "")
    return float(match.group(1)) * (1000 if match.group(2) else 1) if match else 0


async def app_reviews(client: httpx.AsyncClient, apps: list[LandscapeItem]) -> list[LandscapeItem]:
    """Low-rated recent reviews of the leading competing apps: complaints in users' own words."""

    async def one(app: LandscapeItem) -> list[LandscapeItem]:
        match = _APP_ID.search(app.url or "")
        if not match:
            return []
        response = await client.get(
            f"https://itunes.apple.com/us/rss/customerreviews/page=1/id={match.group(1)}"
            "/sortby=mostrecent/json"
        )
        response.raise_for_status()
        entries = (response.json().get("feed") or {}).get("entry") or []
        if isinstance(entries, dict):
            entries = [entries]
        found = []
        for entry in entries:
            stars = int(((entry.get("im:rating") or {}).get("label")) or 0)
            title = ((entry.get("title") or {}).get("label") or "").strip()
            body = ((entry.get("content") or {}).get("label") or "").strip()
            if not 1 <= stars <= 3 or not (title or body):
                continue
            found.append(
                LandscapeItem(
                    kind="complaint",
                    title=title or _clip(body, 80) or "Review",
                    source="App Store reviews",
                    url=app.url,
                    snippet=_clip(body, 260),
                    metric=f"{stars}★ review · {app.title}",
                )
            )
            if len(found) >= REVIEWS_PER_APP:
                break
        return found

    # The apps most people rate say the most about what customers want.
    leaders = sorted(apps, key=_rating_count, reverse=True)[:REVIEW_APPS]
    results = await asyncio.gather(*(one(app) for app in leaders), return_exceptions=True)
    reviews: list[LandscapeItem] = []
    for result in results:
        if isinstance(result, Exception):
            logger.warning(
                "[landscape] app reviews failed", extra={"exception.message": str(result)[:200]}
            )
            continue
        reviews.extend(result)
    return reviews


# --------------------------------- SEC -------------------------------------


def _entity_name(display: str) -> str:
    """'MEALTHY, INC.  (CIK 0001769210)' -> 'Mealthy, Inc.'"""
    name = re.sub(r"\s*\((?:CIK|[A-Z.\-]+)[^)]*\)", "", display).strip()
    if name.isupper():
        name = name.title()
        name = re.sub(r"\b(Llc|Lp|Llp|Plc|Pbc)\b", lambda m: m.group(1).upper(), name)
    return name


async def sec_filings(client: httpx.AsyncClient, query: str) -> list[LandscapeItem]:
    phrase = _phrase(query)
    if " " not in phrase:  # one word ("library") matches thousands of unrelated filings
        return []
    start = date(date.today().year - 6, 1, 1).isoformat()
    response = await client.get(
        "https://efts.sec.gov/LATEST/search-index",
        params={
            "q": f'"{phrase}"',
            "forms": ",".join(_SEC_FORMS),
            "dateRange": "custom",
            "startdt": start,
            "enddt": date.today().isoformat(),
        },
        headers={"User-Agent": SEC_USER_AGENT},
    )
    response.raise_for_status()
    items: list[LandscapeItem] = []
    seen: set[str] = set()
    for hit in (response.json().get("hits") or {}).get("hits", []):
        source = hit.get("_source") or {}
        forms = source.get("root_forms") or [source.get("form")]
        form = next((f for f in forms if f in _SEC_FORMS), None)
        names = source.get("display_names") or []
        ciks = source.get("ciks") or []
        if not form or not names:
            continue
        name = _entity_name(names[0])
        if name.lower() in seen:
            continue
        seen.add(name.lower())
        kind, lead = _SEC_FORMS[form]
        year = _year(source.get("file_date"))
        adsh, _, filename = (hit.get("_id") or "").partition(":")
        url = (
            f"https://www.sec.gov/Archives/edgar/data/{int(ciks[0])}/{adsh.replace('-', '')}/{filename}"
            if ciks and adsh and filename
            else None
        )
        items.append(
            LandscapeItem(
                kind=kind,
                title=name,
                source="SEC EDGAR",
                url=url,
                snippet=lead.format(year=year or "recent", phrase=phrase),
                year=year,
                metric="Crowdfunding filing" if form == "C" else f"Form {form}",
            )
        )
    return items


# --------------------------- Federal Register ------------------------------


async def federal_register(client: httpx.AsyncClient, query: str) -> list[LandscapeItem]:
    response = await client.get(
        "https://www.federalregister.gov/api/v1/documents.json",
        params=[
            ("conditions[term]", query),
            ("conditions[type][]", "RULE"),
            ("conditions[type][]", "PRORULE"),
            ("order", "relevance"),
            ("per_page", 10),
            *(
                ("fields[]", name)
                for name in (
                    "title",
                    "abstract",
                    "publication_date",
                    "type",
                    "html_url",
                    "agencies",
                )
            ),
        ],
    )
    response.raise_for_status()
    items = []
    for doc in response.json().get("results", []):
        agencies = ", ".join(a.get("name") for a in doc.get("agencies") or [] if a.get("name"))
        items.append(
            LandscapeItem(
                kind="regulation",
                title=doc.get("title") or "Federal Register document",
                source="Federal Register",
                url=doc.get("html_url"),
                snippet=_clip(doc.get("abstract")),
                year=_year(doc.get("publication_date")),
                metric=" · ".join(x for x in (doc.get("type"), _clip(agencies, 60)) if x) or None,
            )
        )
    return items


# ---------------------------- Wayback Machine ------------------------------

_NOT_A_COMPANY_SITE = (
    "github.com",
    "news.ycombinator.com",
    "apps.apple.com",
    "itunes.apple.com",
    "sec.gov",
    "wikipedia.org",
    "doi.org",
    "openalex.org",
    "youtube.com",
    "youtu.be",
    "medium.com",
    "substack.com",
    "blogspot.com",
    "twitter.com",
    "x.com",
    "reddit.com",
    "linkedin.com",
)


def _company_domain(url: str | None) -> str | None:
    host = (urlparse(url or "").hostname or "").removeprefix("www.")
    if not host or any(host == d or host.endswith("." + d) for d in _NOT_A_COMPANY_SITE):
        return None
    return host


async def add_launch_years(client: httpx.AsyncClient, items: list[LandscapeItem]) -> bool:
    """Note on each competitor's result when its site first appeared. True if the archive answered."""
    targets: dict[str, list[LandscapeItem]] = {}
    for item in items:
        domain = _company_domain(item.url) if item.kind == "product" else None
        if domain and (domain in targets or len(targets) < WAYBACK_LOOKUPS):
            targets.setdefault(domain, []).append(item)
    if not targets:
        return True

    async def first_capture(domain: str) -> int | None:
        response = await client.get(
            "https://web.archive.org/cdx/search/cdx",
            params={"url": domain, "limit": 1, "output": "json", "fl": "timestamp"},
        )
        response.raise_for_status()
        rows = response.json()
        return (
            int(rows[1][0][:4]) if len(rows) > 1 and rows[1] and rows[1][0][:4].isdigit() else None
        )

    tasks = {asyncio.create_task(first_capture(d)): d for d in targets}
    done, pending = await asyncio.wait(tasks, timeout=WAYBACK_BUDGET_SECONDS)
    for task in pending:  # one slow lookup never costs the others their answer
        task.cancel()
    answered = False
    for task in done:
        year = None if task.exception() else task.result()
        if not year:
            continue
        answered = True
        for item in targets[tasks[task]]:
            note = f"Domain first archived in {year} (Wayback Machine)."
            item.snippet = f"{item.snippet.rstrip('. ')}. {note}" if item.snippet else note
    return answered


# --------------------------- Census (keyed) --------------------------------

_NAICS_CACHE: list[list[str]] | None = None


async def _naics_table(client: httpx.AsyncClient, key: str) -> list[list[str]]:
    global _NAICS_CACHE
    if _NAICS_CACHE is None:
        response = await client.get(
            "https://api.census.gov/data/2022/cbp",
            params={
                "get": "NAICS2017,NAICS2017_LABEL,ESTAB,EMP,PAYANN",
                "for": "us:*",
                "key": key,
            },
        )
        response.raise_for_status()
        _NAICS_CACHE = response.json()[1:]
    return _NAICS_CACHE


def best_industry(rows: list[list[str]], terms: list[str]) -> list[str] | None:
    """The industry whose name shares the most of the note's words; needs two, or a phrase."""
    words = {w[:6] for term in terms for w in term.split() if len(w) >= 4}
    phrases = [term for term in terms if " " in term]
    best, best_score = None, 0
    for row in rows:
        label = (row[1] or "").lower()
        if label.startswith("total"):
            continue
        label_words = {w[:6] for w in re.findall(r"[a-z]+", label)}
        score = len(words & label_words) + 2 * sum(1 for p in phrases if p in label)
        # Prefer the more specific code on ties.
        if score > best_score or (score == best_score and best and len(row[0]) > len(best[0])):
            best, best_score = row, score
    return best if best_score >= 2 else None


async def census_market(client: httpx.AsyncClient, terms: list[str]) -> list[LandscapeItem]:
    key = os.getenv("CENSUS_API_KEY", "").strip()
    if not key:
        return []
    row = best_industry(await _naics_table(client, key), terms)
    if not row:
        return []
    code, label, establishments, employees, payroll = row[:5]
    pay = int(payroll or 0) * 1000  # reported in thousands of dollars
    facts = [
        f"{int(establishments or 0):,} US business locations",
        f"{int(employees or 0):,} employees" if employees and employees != "0" else None,
        f"${pay / 1e9:.1f}B annual payroll"
        if pay >= 1e9
        else f"${pay / 1e6:.0f}M annual payroll"
        if pay
        else None,
    ]
    return [
        LandscapeItem(
            kind="market",
            title=f"{label}: {facts[0]}",
            source="US Census",
            url=f"https://data.census.gov/table?n={code}&tid=CBP2022.CB2200CBP",
            snippet="; ".join(f for f in facts if f)
            + f" (NAICS {code}, County Business Patterns 2022).",
            year=2022,
            metric=f"NAICS {code}",
        )
    ]


# ------------------------- PatentsView (keyed) -----------------------------


async def patents(client: httpx.AsyncClient, query: str) -> list[LandscapeItem]:
    key = os.getenv("PATENTSVIEW_API_KEY", "").strip()
    if not key:
        return []
    response = await client.post(
        "https://search.patentsview.org/api/v1/patent/",
        json={
            "q": {"_text_phrase": {"patent_abstract": _phrase(query)}},
            "f": ["patent_id", "patent_title", "patent_date", "patent_abstract", "assignees"],
            "s": [{"patent_date": "desc"}],
            "o": {"size": 8},
        },
        headers={"X-Api-Key": key, "Accept": "application/json"},
    )
    response.raise_for_status()
    items = []
    for patent in response.json().get("patents") or []:
        owner = next(
            (
                a.get("assignee_organization")
                for a in patent.get("assignees") or []
                if a.get("assignee_organization")
            ),
            None,
        )
        items.append(
            LandscapeItem(
                kind="patent",
                title=patent.get("patent_title") or "Patent",
                source="USPTO",
                url=f"https://patents.google.com/patent/US{patent.get('patent_id')}",
                snippet=_clip(patent.get("patent_abstract")),
                year=_year(patent.get("patent_date")),
                metric=f"Owned by {owner}" if owner else None,
            )
        )
    return items


def keyed_sources() -> dict[str, bool]:
    """Which optional sources are set up on this server."""
    return {
        "US Census": bool(os.getenv("CENSUS_API_KEY", "").strip()),
        "USPTO": bool(os.getenv("PATENTSVIEW_API_KEY", "").strip()),
    }


__all__ = [
    "add_launch_years",
    "app_reviews",
    "app_store",
    "best_industry",
    "census_market",
    "federal_register",
    "keyed_sources",
    "patents",
    "sec_filings",
    "_count",
]
