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
- European Patent Office (Open Patent Services): recent patents and applications worldwide,
  including the US, whose title or abstract names the idea. Needs ``EPO_OPS_KEY`` and
  ``EPO_OPS_SECRET`` (free registration); skipped without them. (USPTO PatentsView, used
  before, was retired in March 2026.)

Hosts are fixed and no person's data is sent: only the search words taken from the note.
"""

from __future__ import annotations

import asyncio
import os
import re
from collections import Counter
from datetime import date
from urllib.parse import urlparse

import httpx
from app.services.ideas.landscape_base import (
    LandscapeItem,
    _clip,
    _compact,
    _count,
    _year,
    title_case,
)
from app.utils.logger import logger

# SEC asks automated clients to name themselves and give a contact address.
SEC_USER_AGENT = "Anyfound Inc. Manifest hello@manifeststartup.com"
WAYBACK_LOOKUPS = 5
WAYBACK_BUDGET_SECONDS = 4.0
REVIEW_APPS = 4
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


def _what_it_does(description: str | None, query: str) -> str | None:
    """The sentence that says what the product does; store copy often opens with a slogan."""
    words = {w[:5].lower() for w in query.split()}
    lines = re.split(r"(?<=[.!?])\s+|\n+", (description or "").strip())
    best, most = None, 0
    for line in lines[:20]:
        text = line.strip(" •-–—*\t")
        if not 40 <= len(text) <= 240 or text.endswith("?") or text.isupper():
            continue
        shared = sum(1 for w in words if w in text.lower())
        if shared > most:
            best, most = text, shared
    enough = most >= min(2, len(words))
    return _clip(best, 160) if best and enough else _first_sentence(description)


async def app_store(client: httpx.AsyncClient, query: str) -> list[LandscapeItem]:
    response = await client.get(
        "https://itunes.apple.com/search",
        params={"term": query, "entity": "software", "limit": 12, "country": "us"},
    )
    response.raise_for_status()
    items = []
    about_games = re.search(r"\b(game|gam(er|ing)|puzzle|play)", query, re.IGNORECASE)
    for app in response.json().get("results", []):
        if app.get("primaryGenreName") == "Games" and not about_games:
            continue  # a game that mentions "machine learning" is not a rival tool
        rating = app.get("averageUserRating")
        ratings = int(app.get("userRatingCount") or 0)
        price = app.get("formattedPrice") or ("Free" if not app.get("price") else None)
        traction = (
            f"{float(rating):.1f}★ from {_compact(ratings)} ratings" if rating and ratings else None
        )
        seller = app.get("sellerName") or app.get("artistName")
        about = _what_it_does(app.get("description"), query)
        items.append(
            LandscapeItem(
                kind="product",
                title=app.get("trackName") or "App",
                source="App Store",
                url=app.get("trackViewUrl"),
                snippet=" · ".join(x for x in (seller, about) if x) or None,
                year=_year(app.get("releaseDate")),
                metric=" · ".join(x for x in (traction, price) if x) or None,
                image=app.get("artworkUrl100"),
                screenshot=next(iter(app.get("screenshotUrls") or []), None),
                price=price,
                rating=f"{float(rating):.1f}★ ({_compact(ratings)})" if traction else None,
                listing=(app.get("description") or "")[:4000] or None,
            )
        )
    return items


# What a low review is about, by its words. A review can be about several.
PAINS = {
    "price or subscriptions": r"subscri|\bpay|paid\b|\bpric|expensive|\bcosts?\b|charged|refund"
    r"|money|paywall",
    "crashes and bugs": r"crash|\bbugs?\b|buggy|glitch|broken|freez|\berrors?\b"
    r"|(not|n.t) (work|load|open)",
    "signing in or syncing": r"\blog(ged|ging)? ?in|\bsign(ed|ing)? ?(in|up)|password|\bsync",
    "missing features": r"\bwish\b|missing|no way to|can.?t (add|edit|change)|would be (nice|great)",
    "typing things in": r"by hand|manual(ly)? (add|enter|input|typ)|tedious|time.?consuming",
    "wrong results": r"\bwrong\b|inaccura|incorrect",
    "ads": r"\bads?\b|advert",
    "lost data": r"\blost\b|deleted (all|my)|disappear|\bgone\b",
}
# Reviewers saying they paid for the app, not that they bought groceries.
_PAID = re.compile(
    r"\bi(.ve| have)? ?(just |already |happily |gladly )?(paid for|bought|purchased) "
    r"(it|this|the (app|full|pro|premium)|(a|an|the) [a-z]* ?(subscription|membership|version))"
    r"|\bi(.ve| have)? ?(just |already )?subscribed\b|\bmy (paid |annual |yearly )?subscription\b"
    r"|\bworth (every penny|the (money|price|cost|subscription))|money back",
    re.IGNORECASE,
)


def _pains(text: str) -> list[str]:
    return [pain for pain, words in PAINS.items() if re.search(words, text, re.IGNORECASE)]


_APP_ID = re.compile(r"/id(\d+)")


def rating_count(app: LandscapeItem) -> float:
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
        said = []
        for entry in entries:
            stars = int(((entry.get("im:rating") or {}).get("label")) or 0)
            if stars:
                words = (
                    (entry.get(part) or {}).get("label") or "" for part in ("title", "content")
                )
                said.append((stars, ". ".join(words)))
        pains = Counter(pain for stars, text in said if stars <= 3 for pain in _pains(text))
        spread = [
            ["low", sum(1 for stars, _ in said if stars <= 3)],
            ["all", len(said)],
            ["paid", sum(1 for _, text in said if _PAID.search(text))],
            *([pain, count] for pain, count in pains.most_common()),
        ]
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
                    year=_year((entry.get("updated") or {}).get("label")),
                    topic=re.split(r"\s[–—-]\s|:\s", app.title, maxsplit=1)[0].strip(),
                    series=spread,
                )
            )
            if len(found) >= REVIEWS_PER_APP:
                break
        return found

    # The apps most people rate say the most about what customers want.
    leaders = sorted(apps, key=rating_count, reverse=True)[:REVIEW_APPS]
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
    return title_case(name) if name.isupper() else name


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
            series=[
                ["business locations", int(establishments or 0)],
                ["people employed", int(employees or 0)],
                ["paid in wages a year", pay],
            ],
        )
    ]


# ------------------- European Patent Office OPS (keyed) --------------------

EPO_OPS = "https://ops.epo.org/3.2"
PATENT_YEARS = 10
_epo_token: dict[str, float | str] = {}


def _epo_credentials() -> tuple[str, str] | None:
    key = os.getenv("EPO_OPS_KEY", "").strip()
    secret = os.getenv("EPO_OPS_SECRET", "").strip()
    return (key, secret) if key and secret else None


async def _epo_access_token(client: httpx.AsyncClient, credentials: tuple[str, str]) -> str:
    """OPS issues 20-minute tokens; reuse one until a minute before it expires."""
    now = asyncio.get_running_loop().time()
    if _epo_token.get("value") and float(_epo_token.get("expires", 0)) > now:
        return str(_epo_token["value"])
    response = await client.post(
        f"{EPO_OPS}/auth/accesstoken",
        data={"grant_type": "client_credentials"},
        auth=credentials,
    )
    response.raise_for_status()
    body = response.json()
    _epo_token.update(
        value=body["access_token"], expires=now + int(body.get("expires_in") or 1200) - 60
    )
    return body["access_token"]


def _as_list(value) -> list:
    """OPS JSON gives one child as an object and several as a list."""
    if value is None:
        return []
    return value if isinstance(value, list) else [value]


def _text(value) -> str:
    """The text of an OPS node: {"$": "..."}, a list of them, or {"p": ...} paragraphs."""
    if isinstance(value, dict):
        return _text(value.get("$") if "$" in value else value.get("p"))
    if isinstance(value, list):
        return " ".join(_text(v) for v in value)
    return str(value or "")


def _english(nodes) -> str:
    """The English version of a title or abstract, else the first one there is."""
    nodes = _as_list(nodes)
    pick = next((n for n in nodes if isinstance(n, dict) and n.get("@lang") == "en"), None)
    return _text(pick or (nodes[0] if nodes else None)).strip()


def _cql_phrase(query: str) -> str:
    return " ".join(re.sub(r'["\\]', " ", _phrase(query)).split())


async def patents(client: httpx.AsyncClient, query: str) -> list[LandscapeItem]:
    """Recent patents and published applications worldwide whose title or abstract holds the
    idea's phrase, one per patent family (the same invention filed in several countries)."""
    credentials = _epo_credentials()
    phrase = _cql_phrase(query)
    if not credentials or not phrase:
        return []
    token = await _epo_access_token(client, credentials)
    year = date.today().year
    response = await client.get(
        f"{EPO_OPS}/rest-services/published-data/search/biblio",
        params={
            "q": f'ta="{phrase}" and pd within "{year - PATENT_YEARS}0101 {year}1231"',
            "Range": "1-25",
        },
        headers={"Authorization": f"Bearer {token}", "Accept": "application/json"},
    )
    if response.status_code == 404:  # OPS answers "no results" with 404
        return []
    response.raise_for_status()
    result = (
        (response.json().get("ops:world-patent-data") or {}).get("ops:biblio-search") or {}
    ).get("ops:search-result") or {}
    items, families = [], set()
    for wrapper in _as_list(result.get("exchange-documents")):
        for document in _as_list((wrapper or {}).get("exchange-document")):
            family = document.get("@family-id")
            if family in families:
                continue
            biblio = document.get("bibliographic-data") or {}
            title = _english(biblio.get("invention-title"))
            ids = _as_list((biblio.get("publication-reference") or {}).get("document-id"))
            docdb = next((d for d in ids if d.get("@document-id-type") == "docdb"), None)
            if not title or not docdb:
                continue
            families.add(family)
            number = "".join(_text(docdb.get(k)) for k in ("country", "doc-number", "kind"))
            applicants = _as_list(
                ((biblio.get("parties") or {}).get("applicants") or {}).get("applicant")
            )
            owner = next(
                (
                    # docdb names end in the applicant's country: "ACME FOODS INC [US]"
                    re.sub(
                        r"\s*\[[A-Z]{2}\]$",
                        "",
                        _text((a.get("applicant-name") or {}).get("name")).strip(" ,"),
                    )
                    for a in applicants
                    if a.get("@data-format") == "docdb"
                ),
                None,
            )
            published = _text(docdb.get("date"))
            items.append(
                LandscapeItem(
                    kind="patent",
                    title=_clip(title.capitalize() if title.isupper() else title, 160) or title,
                    source="European Patent Office",
                    url=f"https://worldwide.espacenet.com/patent/search?q=pn%3D{number}",
                    snippet=_clip(_english(document.get("abstract"))),
                    year=int(published[:4]) if published[:4].isdigit() else None,
                    metric=f"{number} · {title_case(owner)}" if owner else number,
                )
            )
            if len(items) >= 8:
                return items
    return items


def keyed_sources() -> dict[str, bool]:
    """Which optional sources are set up on this server."""
    return {
        "US Census": bool(os.getenv("CENSUS_API_KEY", "").strip()),
        "European Patent Office": _epo_credentials() is not None,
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
