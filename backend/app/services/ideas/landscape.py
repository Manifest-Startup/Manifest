"""Idea landscape: who else is building this, what research exists and what people say.

Works with no AI key. It derives search terms from the note, asks free public
sources in parallel and returns plain, cited results. Every result carries its
source, so the founder can see where it came from and change the search.

Sources (fixed hosts, no keys): OpenAlex (research), Hacker News (launches and
discussion), GitHub (open-source products), Wikipedia (concepts and companies), and the
market sources in ``market_sources``: App Store apps and their reviews, SEC EDGAR filings,
the Federal Register and the Wayback Machine (plus US Census and the
European Patent Office when their free keys are set). Published Manifest ideas are added by the resolver, which
owns database access.
"""

from __future__ import annotations

import asyncio
import os
import re
from collections import Counter
from dataclasses import dataclass, field
from typing import Any

import httpx
from app.services.ideas import market_sources, public_data
from app.services.ideas.landscape_base import (
    LandscapeItem,
    SourceStatus,
    _clip,
    _count,
    _year,
)
from app.utils.logger import logger

TIMEOUT_SECONDS = 9.0
PER_SOURCE = 6
MAX_TERMS = 6
USER_AGENT = "ManifestLandscape/1.0 (+https://github.com/Manifest-Startup/Manifest)"

_STOPWORDS = frozenset(
    [
        "a",
        "about",
        "above",
        "after",
        "again",
        "all",
        "also",
        "am",
        "an",
        "and",
        "any",
        "app",
        "apps",
        "are",
        "as",
        "at",
        "be",
        "because",
        "been",
        "before",
        "being",
        "below",
        "between",
        "both",
        "but",
        "by",
        "can",
        "could",
        "did",
        "do",
        "does",
        "doing",
        "down",
        "during",
        "each",
        "easy",
        "etc",
        "every",
        "few",
        "for",
        "from",
        "further",
        "get",
        "gets",
        "go",
        "going",
        "good",
        "had",
        "has",
        "have",
        "having",
        "he",
        "her",
        "here",
        "hers",
        "him",
        "his",
        "how",
        "i",
        "idea",
        "ideas",
        "if",
        "in",
        "into",
        "is",
        "it",
        "its",
        "itself",
        "just",
        "let",
        "lets",
        "like",
        "make",
        "makes",
        "making",
        "many",
        "may",
        "me",
        "more",
        "most",
        "much",
        "must",
        "my",
        "need",
        "needs",
        "new",
        "no",
        "nor",
        "not",
        "now",
        "of",
        "off",
        "on",
        "once",
        "one",
        "only",
        "or",
        "other",
        "our",
        "ours",
        "out",
        "over",
        "own",
        "people",
        "platform",
        "product",
        "products",
        "really",
        "same",
        "she",
        "should",
        "so",
        "some",
        "something",
        "such",
        "than",
        "that",
        "the",
        "their",
        "them",
        "then",
        "there",
        "these",
        "they",
        "thing",
        "things",
        "this",
        "those",
        "through",
        "to",
        "too",
        "tool",
        "tools",
        "under",
        "until",
        "up",
        "use",
        "used",
        "user",
        "users",
        "uses",
        "using",
        "very",
        "via",
        "want",
        "wants",
        "was",
        "way",
        "ways",
        "we",
        "well",
        "were",
        "what",
        "when",
        "where",
        "which",
        "while",
        "who",
        "whom",
        "why",
        "will",
        "with",
        "would",
        "you",
        "your",
        "yours",
        "build",
        "building",
        "built",
        "help",
        "helps",
        "simple",
        "better",
        "best",
        "lot",
        "lots",
        "allow",
        "allows",
        "able",
        "based",
        "first",
        "next",
        "think",
        "thinking",
        "work",
        "works",
        "without",
        "within",
        "across",
        "around",
        "them",
        "turn",
        "turns",
        "rough",
        "quick",
        "quickly",
        "fast",
        "faster",
        "help",
        "helping",
        "lets",
        "let's",
        "give",
        "gives",
        "keep",
        "keeps",
        "find",
        "finds",
        "take",
        "takes",
        "see",
        "sees",
        "know",
        "knows",
        "feel",
        "real",
        "today",
        "day",
        "days",
        "time",
        "times",
        "year",
        "years",
        "every",
        "everyone",
        "thing",
        "great",
        "small",
        "big",
        "large",
        "huge",
        "whole",
        "full",
        "kind",
        "kinds",
        "type",
        "types",
        "part",
        "parts",
        "start",
        "starts",
        "started",
        "stop",
        "snap",
        "photo",
        "photos",
        "picture",
        "pictures",
        "click",
        "tap",
        "tracks",
        "track",
        "tracking",
        "suggest",
        "suggests",
        "busy",
        "read",
        "reads",
        "item",
        "items",
        "stuff",
        "lot",
        "thing",
    ]
)


@dataclass
class Landscape:
    query: str
    terms: list[str]
    items: list[LandscapeItem] = field(default_factory=list)
    sources: list[SourceStatus] = field(default_factory=list)


def plain_text(value: str) -> str:
    """Note HTML or Markdown to plain words."""
    text = re.sub(r"<[^>]+>", " ", value or "")
    text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text)
    text = re.sub(r"https?://\S+", " ", text)
    text = text.replace("&nbsp;", " ")
    return re.sub(r"\s+", " ", text).strip()


def _words(text: str) -> list[str]:
    """Lower-case words with stopwords kept as None, so phrases never jump over them."""
    out: list[str] = []
    # Punctuation ends a phrase: "library: neighbors" is two thoughts, not one.
    for word in re.findall(r"[a-z][a-z0-9+\-]*|[.,;:!?()\[\]\"“”]", plain_text(text).lower()):
        word = word.strip("-")
        out.append(word if len(word) >= 3 and word not in _STOPWORDS else "")
    return out


# Titles the apps give a new idea before the founder names it; they say nothing about the idea.
PLACEHOLDER_TITLES = frozenset({"brand new idea", "untitled idea", "untitled", "new idea"})


def extract_terms(text: str, title: str = "", limit: int = MAX_TERMS) -> list[str]:
    """The note's most telling phrases and words, most important first.

    Two-word phrases ("voice notes", "meal planning") lead, because keyword
    search engines match them far more precisely than single words.
    """
    if (title or "").strip().lower() in PLACEHOLDER_TITLES:
        title = ""
    counts: Counter[str] = Counter()
    pairs: Counter[str] = Counter()
    order: dict[str, int] = {}
    for weight, source in ((2, title), (1, text)):
        words = _words(source)
        for index, word in enumerate(words):
            if not word:
                continue
            counts[word] += weight
            order.setdefault(word, len(order))
            if index + 1 < len(words) and words[index + 1]:
                pair = f"{word} {words[index + 1]}"
                pairs[pair] += weight
                order.setdefault(pair, len(order))

    def score(term: str) -> float:
        parts = term.split()
        return (
            sum(counts[part] for part in parts) + (pairs[term] - 1) * 2
            if len(parts) > 1
            else counts[term]
        )

    phrases = sorted(pairs, key=lambda t: (-score(t), order[t]))[:2]
    covered = {part for phrase in phrases for part in phrase.split()}
    stems = {_stem(word) for word in covered}
    singles = []
    for word in sorted(counts, key=lambda w: (-counts[w], order[w])):
        if _stem(word) not in stems:
            stems.add(_stem(word))
            singles.append(word)
    return (phrases + singles)[:limit]


def _stem(word: str) -> str:
    return word[:6] if len(word) > 6 else word.rstrip("s")


def relevance(item: LandscapeItem, terms: list[str]) -> tuple[int, int]:
    """(distinct search words the result mentions, weighted score with title words double).

    Words match at word starts only, so "plan" matches "planning" but "live" never matches "delivery".
    """
    stems = {_stem(word) for term in terms for word in term.split()}
    title = (item.title or "").lower()
    body = (item.snippet or "").lower()

    def has(stem: str, text: str) -> bool:
        return re.search(rf"(?<![a-z0-9]){re.escape(stem)}", text) is not None

    hits = [2 if has(stem, title) else 1 if has(stem, body) else 0 for stem in stems]
    # A two-word phrase found intact ("meal plan") is worth a word of its own.
    phrases = sum(1 for term in terms if " " in term and term in f"{title} {body}")
    return sum(1 for hit in hits if hit) + phrases, sum(hits) + phrases * 2


def _abstract(inverted: dict[str, list[int]] | None) -> str | None:
    if not inverted:
        return None
    positions = sorted((pos, word) for word, spots in inverted.items() for pos in spots)
    return " ".join(word for _, word in positions[:60])


async def _openalex(client: httpx.AsyncClient, query: str) -> list[LandscapeItem]:
    response = await client.get(
        "https://api.openalex.org/works",
        params={
            "search": query,
            "per-page": PER_SOURCE * 3,
            "select": "id,display_name,publication_year,cited_by_count,doi,primary_location,abstract_inverted_index",
        },
    )
    response.raise_for_status()
    items = []
    for work in response.json().get("results", []):
        venue = ((work.get("primary_location") or {}).get("source") or {}).get("display_name")
        cites = int(work.get("cited_by_count") or 0)
        items.append(
            LandscapeItem(
                kind="research",
                title=work.get("display_name") or "Untitled work",
                source="OpenAlex",
                url=work.get("doi") or work.get("id"),
                snippet=_clip(_abstract(work.get("abstract_inverted_index"))),
                year=work.get("publication_year"),
                metric=_count(cites, "citation") or (_clip(venue, 40) if venue else None),
            )
        )
    return items


async def _hacker_news(client: httpx.AsyncClient, query: str) -> list[LandscapeItem]:
    response = await client.get(
        "https://hn.algolia.com/api/v1/search",
        params={"query": query, "tags": "story", "hitsPerPage": PER_SOURCE * 2},
    )
    response.raise_for_status()
    items = []
    for hit in response.json().get("hits", []):
        title = hit.get("title") or ""
        if not title:
            continue
        discussion = f"https://news.ycombinator.com/item?id={hit.get('objectID')}"
        comments = int(hit.get("num_comments") or 0)
        is_launch = title.lower().startswith(("show hn", "launch hn"))
        items.append(
            LandscapeItem(
                kind="product" if is_launch else "discussion",
                title=re.sub(r"^(show|launch) hn:\s*", "", title, flags=re.IGNORECASE),
                source="Hacker News",
                url=hit.get("url") or discussion,
                snippet=(
                    f"Launched on Hacker News · {comments} comments"
                    if is_launch
                    else f"Hacker News thread · {comments} comments"
                ),
                year=_year(hit.get("created_at")),
                metric=_count(int(hit.get("points") or 0), "point"),
            )
        )
    return items


def _github_headers() -> dict[str, str]:
    """The server's own token, when set, lifts GitHub's anonymous search limit (10 a minute)."""
    headers = {"Accept": "application/vnd.github+json"}
    token = os.getenv("MANIFEST_GITHUB_TOKEN") or os.getenv("GITHUB_TOKEN")
    if token:
        headers["Authorization"] = f"Bearer {token}"
    return headers


async def _github(client: httpx.AsyncClient, query: str) -> list[LandscapeItem]:
    response = await client.get(
        "https://api.github.com/search/repositories",
        params={"q": query, "sort": "stars", "order": "desc", "per_page": PER_SOURCE},
        headers=_github_headers(),
    )
    response.raise_for_status()
    return [
        LandscapeItem(
            kind="product",
            title=repo.get("full_name") or repo.get("name") or "Repository",
            source="GitHub",
            url=repo.get("homepage") or repo.get("html_url"),
            snippet=_clip(repo.get("description")),
            year=_year(repo.get("pushed_at")),
            metric=_count(int(repo.get("stargazers_count") or 0), "star"),
        )
        for repo in response.json().get("items", [])
    ]


async def _wikipedia(client: httpx.AsyncClient, query: str) -> list[LandscapeItem]:
    response = await client.get(
        "https://en.wikipedia.org/w/rest.php/v1/search/page",
        params={"q": query, "limit": 4},
    )
    response.raise_for_status()
    return [
        LandscapeItem(
            kind="concept",
            title=page.get("title") or "Article",
            source="Wikipedia",
            url=f"https://en.wikipedia.org/wiki/{(page.get('key') or '').replace(' ', '_')}",
            snippet=_clip(page.get("description") or page.get("excerpt")),
        )
        for page in response.json().get("pages", [])
        if page.get("key")
    ]


# (name, fetcher, how many terms its search takes well, how its results are checked):
# "filter" keeps results about the note (keyword APIs match loosely); "exact" trusts a source
# that searched the exact phrase.
_SOURCES = (
    ("OpenAlex", _openalex, 4, "filter"),
    ("Hacker News", _hacker_news, 2, "filter"),
    ("GitHub", _github, 2, "filter"),
    ("App Store", market_sources.app_store, 2, "filter"),
    ("SEC EDGAR", market_sources.sec_filings, 1, "exact"),
    ("Federal Register", market_sources.federal_register, 2, "filter"),
    ("USAspending", public_data.federal_awards, 2, "filter"),
    ("ClinicalTrials.gov", public_data.clinical_trials, 2, "filter"),
    ("openFDA", public_data.fda_devices, 1, "exact"),
    ("npm", public_data.npm_packages, 2, "filter"),
    ("Wikipedia", _wikipedia, 2, "filter"),
)
# Sources that need a free key on this server; asked only when the key is set.
_KEYED_SOURCES = (("European Patent Office", market_sources.patents, 1, "exact"),)


def _active_sources():
    keyed = market_sources.keyed_sources()
    return (*_SOURCES, *(s for s in _KEYED_SOURCES if keyed.get(s[0])))


# Phrases that are also figures of speech: a result using the idiom is not about the idea.
_IDIOMS = {
    "dog food": re.compile(
        r"\b(eat|eats|eating|ate|own|no)\b[^.]{0,20}\bdog[- ]?food|\bdog-?food(ing|ed)\b|\bdogfood",
        re.I,
    ),
    "low hanging": re.compile(r"low[- ]hanging fruit", re.I),
    "silver bullet": re.compile(r"silver bullet", re.I),
    "moving target": re.compile(r"moving target", re.I),
}


def _idiomatic(item: LandscapeItem, terms: list[str]) -> bool:
    text = f"{item.title} {item.snippet or ''}"
    joined = " ".join(terms)
    return any(phrase in joined and idiom.search(text) for phrase, idiom in _IDIOMS.items())


def _relevant(
    items: list[LandscapeItem], terms: list[str], asked: list[str] | None = None
) -> list[LandscapeItem]:
    """Results that are about the note, not that merely share a word with it.

    A result must mention enough of the note's words (one for a one-word search; otherwise at
    least two and about a third of them, three when a long query was sent, since long queries
    match loosely). It must also be about the note: one of the note's phrases found intact, or
    one more of the note's words than the floor with one of them in its title. So "shed: a
    shared editor" no longer passes for a neighborhood tool library.
    """
    words = {word for term in terms for word in term.split()}
    asked_words = {word for term in (asked or terms) for word in term.split()}
    if len(words) < 2:
        floor = 1
    else:
        floor = max(3 if len(asked_words) >= 5 else 2, min(4, -(-len(words) // 3)))

    def mentions(word: str, text: str) -> bool:
        return re.search(rf"(?<![a-z0-9]){re.escape(_stem(word))}", text) is not None

    def about_the_note(item: LandscapeItem, hits: int) -> bool:
        if len(words) < 2:
            return True
        title = (item.title or "").lower()
        text = f"{title} {(item.snippet or '').lower()}"
        if any(" " in term and term in text for term in terms):
            return True
        return hits > floor and any(mentions(word, title) for word in words)

    ranked = sorted(items, key=lambda item: relevance(item, terms), reverse=True)
    ranked = [item for item in ranked if not _idiomatic(item, terms)]
    kept = []
    for item in ranked:
        hits = relevance(item, terms)[0]
        if hits >= floor and about_the_note(item, hits):
            kept.append(item)
    return kept


async def _ask(
    client, name, fetch, query_terms: list[str], all_terms: list[str], mode: str = "filter"
) -> tuple[SourceStatus, list[LandscapeItem]]:
    """Ask one source; while it finds little, widen the search with fewer words."""
    attempts = [query_terms, query_terms[:2], *([term] for term in all_terms[:3])]
    attempts = [a for i, a in enumerate(attempts) if a and a not in attempts[:i]]
    try:
        kept: list[LandscapeItem] = []
        for attempt in attempts:
            found = await fetch(client, " ".join(attempt))
            if mode == "filter":
                found = _relevant(found, all_terms, attempt)
            kept += [item for item in found if item not in kept]
            if len(kept) >= PER_SOURCE // 2:
                break
        return SourceStatus(name=name, ok=True), kept
    except Exception as exc:  # one source down never blanks the landscape
        logger.warning(
            "[landscape] source failed",
            extra={"landscape.source": name, "exception.message": str(exc)[:200]},
        )
        return SourceStatus(name=name, ok=False), []


async def _follow_ups(
    client: httpx.AsyncClient, items: list[LandscapeItem], terms: list[str]
) -> tuple[list[SourceStatus], list[LandscapeItem]]:
    """Sources that build on the first round: reviews of the apps found, when each competitor
    went online, and the size of the closest industry."""
    apps = [item for item in items if item.source == "App Store"]
    statuses: list[SourceStatus] = []

    async def reviews():
        return await market_sources.app_reviews(client, apps) if apps else []

    async def census():
        return await market_sources.census_market(client, terms)

    found_reviews, archive_ok, market, revenue_ok, interest = await asyncio.gather(
        reviews(),
        market_sources.add_launch_years(client, items),
        census(),
        public_data.add_company_revenue(client, items),
        public_data.wikipedia_interest(client, items),
        return_exceptions=True,
    )
    extra: list[LandscapeItem] = []
    if apps:
        ok = not isinstance(found_reviews, Exception)
        reviews_list = found_reviews if ok else []
        statuses.append(SourceStatus("App Store reviews", ok, len(reviews_list)))
        extra += reviews_list
    statuses.append(SourceStatus("Wayback Machine", archive_ok is True))
    if any(item.kind == "company" for item in items):
        statuses.append(SourceStatus("SEC financial data", revenue_ok is True))
    if any(item.source == "Wikipedia" for item in items):
        ok = not isinstance(interest, Exception)
        interest_list = interest if ok else []
        statuses.append(SourceStatus("Wikipedia page views", ok, len(interest_list)))
        extra += interest_list
    if market_sources.keyed_sources()["US Census"]:
        ok = not isinstance(market, Exception)
        if not ok:
            logger.warning(
                "[landscape] source failed",
                extra={"landscape.source": "US Census", "exception.message": str(market)[:200]},
            )
        market_list = market if ok else []
        statuses.append(SourceStatus("US Census", ok, len(market_list)))
        extra += market_list
    return statuses, extra


async def search_landscape(
    text: str, title: str = "", query: str | None = None, client: httpx.AsyncClient | None = None
) -> Landscape:
    """Search every public source at once. ``query`` overrides the terms taken from the note."""
    terms = extract_terms(query, limit=8) if query and query.strip() else extract_terms(text, title)
    landscape = Landscape(query=(query or "").strip() or " ".join(terms), terms=terms)
    if not terms:
        return landscape

    owns_client = client is None
    client = client or httpx.AsyncClient(
        timeout=TIMEOUT_SECONDS, headers={"User-Agent": USER_AGENT}, follow_redirects=True
    )
    try:
        results = await asyncio.gather(
            *(
                _ask(client, name, fetch, terms[:width], terms, mode)
                for name, fetch, width, mode in _active_sources()
            )
        )
        found = [item for _, items in results for item in items]
        follow_statuses, follow_items = await _follow_ups(client, found, terms)
    finally:
        if owns_client:
            await client.aclose()

    seen: set[str] = set()
    for status, items in results:
        kept = []
        for item in items:
            key = (item.url or item.title).lower().rstrip("/")
            if key in seen or len(kept) >= PER_SOURCE:
                continue
            seen.add(key)
            kept.append(item)
        status.count = len(kept)
        landscape.sources.append(status)
        landscape.items.extend(kept)
    landscape.sources.extend(follow_statuses)
    landscape.items.extend(follow_items)
    return landscape


def as_dict(landscape: Landscape) -> dict[str, Any]:
    """Cache-friendly form."""
    return {
        "query": landscape.query,
        "terms": landscape.terms,
        "items": [item.__dict__ for item in landscape.items],
        "sources": [status.__dict__ for status in landscape.sources],
    }


# --------------------------- Summary ---------------------------------------
# A short read of the landscape from a customer's point of view. Every sentence
# cites numbered sources (1-based positions in the mixed list) and, where it
# can, the exact words it rests on, so the panel can mark them in the source.

SOURCE_ORDER = (
    "Manifest",
    "App Store",
    "Hacker News",
    "SEC EDGAR",
    "GitHub",
    "App Store reviews",
    "US Census",
    "OpenAlex",
    "USAspending",
    "Wikipedia page views",
    "ClinicalTrials.gov",
    "npm",
    "Federal Register",
    "openFDA",
    "European Patent Office",
    "Wikipedia",
)


def mix_items(items: list[LandscapeItem]) -> list[LandscapeItem]:
    """One list, mixed: each source's best remaining result in turn."""
    queues: dict[str, list[LandscapeItem]] = {}
    for item in items:
        queues.setdefault(item.source, []).append(item)
    order = sorted(
        queues,
        key=lambda s: SOURCE_ORDER.index(s) if s in SOURCE_ORDER else len(SOURCE_ORDER),
    )
    mixed: list[LandscapeItem] = []
    while any(queues[source] for source in order):
        for source in order:
            if queues[source]:
                mixed.append(queues[source].pop(0))
    return mixed


@dataclass
class SummarySentence:
    text: str
    citations: list[int]
    quote: str | None = None


@dataclass
class SummaryParagraph:
    lead: str
    sentences: list[SummarySentence]


def traction(item: LandscapeItem) -> float:
    """People engaged with a result, read from its metric: ratings, stars or points."""
    match = re.search(
        r"([\d.]+)([kM]?) (ratings?|stars?|points?|weekly downloads)\b", item.metric or ""
    )
    if not match:
        return 0
    count = float(match.group(1)) * {"k": 1e3, "M": 1e6}.get(match.group(2), 1)
    # A weekly download is far weaker evidence than a rating, star or vote.
    return count / 100 if match.group(3) == "weekly downloads" else count


def _first_sentence(text: str | None, limit: int = 180) -> str | None:
    if not text:
        return None
    sentence = re.split(r"(?<=[.!?])\s", text.strip(), maxsplit=1)[0].rstrip("…")
    return _clip(sentence, limit)


def _product_name(item: LandscapeItem) -> str:
    if item.source == "GitHub":
        name = item.title.split("/")[-1]
        return re.sub(r"[-_]+", " ", name).strip()
    return re.split(r"\s[–—-]\s", item.title, maxsplit=1)[0].strip()


_QUOTE_MARKS = "\"'“”‘’"


def _quoted(title: str) -> str:
    """“Title”, without doubling quotes a title already carries."""
    inner = title.strip().strip(_QUOTE_MARKS).strip()
    return f"“{inner}”"


def _lower_first(text: str) -> str:
    """'Equity crowdfunding…' -> 'equity crowdfunding…', but 'IPO registration…' stays."""
    return text[:1].lower() + text[1:] if text[1:2].islower() else text


# Short words real English uses; anything else that short is usually a fragment of a broken word.
_SHORT_WORDS = frozenset(
    "a i an as at be by do go he if in is it me my no of on or so to up us we vs".split()
)


def _garbled(text: str) -> bool:
    """Scanned abstracts sometimes break words apart ('the ef fect of the fee ding')."""
    words = re.findall(r"[A-Za-z]+", text)
    fragments = [w for w in words if len(w) <= 2 and w.lower() not in _SHORT_WORDS]
    return len(fragments) >= 4 and len(fragments) / max(len(words), 1) > 0.12


_LAUNCH_NOTE = re.compile(r"Domain first archived in (\d{4}) \(Wayback Machine\)\.")


def _product_sentence(n: int, item: LandscapeItem) -> SummarySentence:
    detail = _first_sentence(item.snippet) if item.source == "GitHub" else None
    if item.source == "Hacker News":
        detail = item.title[len(_product_name(item)) :].strip(" –—-") or None
    name = _product_name(item)
    if detail and detail.lower().startswith(name.lower()):
        detail = detail[len(name) :].lstrip(" :–—-") or None
    if detail:
        detail = _LAUNCH_NOTE.sub("", detail).strip(" ·") or None
    if detail and re.match(r"(is|are)\s", detail):  # "flagsmith: is an open-source…"
        detail = re.sub(r"^(is|are)\s+", "", detail)
    text = f"{name}: {detail}" if detail else item.title
    launched = _LAUNCH_NOTE.search(item.snippet or "")
    facts = "; ".join(
        x
        for x in (item.metric, f"domain first archived {launched.group(1)}" if launched else None)
        if x
    )
    if facts:
        text = f"{text} ({item.source}: {facts})"
    return SummarySentence(text=text, citations=[n], quote=detail or item.title)


def _money_sentence(n: int, item: LandscapeItem) -> SummarySentence | None:
    if not item.snippet:
        return None
    return SummarySentence(
        text=f"{item.title} — {_lower_first(item.snippet)}", citations=[n], quote=item.snippet
    )


# Words that mark the sentence of a review where the complaint is, not the polite opener.
_COMPLAINT_CUES = re.compile(
    r"\b(but|however|wish|doesn'?t|don'?t|can'?t|won'?t|isn'?t|not|no longer|never|charged|crash"
    r"|bug|broken|slow|annoying|frustrat|useless|missing|lack|needs work|too many|ads?|subscription"
    r"|paywall|expensive|refund)",
    re.IGNORECASE,
)


def _complaint_words(item: LandscapeItem) -> str:
    sentences = re.split(r"(?<=[.!?])\s+", (item.snippet or "").strip())
    pick = next((s for s in sentences if _COMPLAINT_CUES.search(s)), None)
    pick = pick or (sentences[0] if sentences and sentences[0] else None)
    return _clip(pick.rstrip("…"), 140) if pick else item.title


def _complaint_sentence(n: int, item: LandscapeItem) -> SummarySentence | None:
    words = _complaint_words(item)
    if len(words) < 25:  # "Watch Apple" says nothing a founder can use
        return None
    about = f" ({item.metric})" if item.metric else ""
    return SummarySentence(text=f"{_quoted(words)}{about}", citations=[n], quote=words.rstrip("…"))


def _thread_sentence(n: int, item: LandscapeItem) -> SummarySentence:
    where = ", ".join(x for x in (item.source, item.metric) if x)
    return SummarySentence(text=f"{_quoted(item.title)} ({where})", citations=[n], quote=item.title)


def _market_sentence(n: int, item: LandscapeItem) -> SummarySentence:
    if item.kind == "adoption":
        about = (_first_sentence(item.snippet, 90) or "").rstrip(".")
        what = f": {about}" if about else ""
        return SummarySentence(
            text=f"{item.title} (npm{what}): {item.metric}", citations=[n], quote=item.title
        )
    if item.kind == "signal":
        return SummarySentence(
            text=f"{item.title}; {_lower_first(item.snippet)}" if item.snippet else item.title,
            citations=[n],
            quote=item.snippet,
        )
    return SummarySentence(text=item.snippet or item.title, citations=[n], quote=item.snippet)


# Section labels abstracts open with ("Aim:", "Background:"), which say nothing on their own.
_STUDY_LABEL = re.compile(
    r"^\s*(aims?|background|objectives?|purpose|introduction|context|abstract)\s*[:.]\s*",
    re.IGNORECASE,
)


def _paper_sentence(n: int, item: LandscapeItem) -> SummarySentence | None:
    if item.kind == "trial":
        context = ", ".join(str(x) for x in (item.year, item.metric) if x)
        label = f"Clinical study ({context})" if context else "Clinical study"
        return SummarySentence(
            text=f"{label}: {_quoted(item.title)}", citations=[n], quote=item.title
        )
    if not item.snippet or _garbled(item.snippet):
        return None
    finding = _first_sentence(_STUDY_LABEL.sub("", item.snippet), 130)
    year = f" ({item.year})" if item.year else ""
    return SummarySentence(
        text=f"Published research{year}: {finding}", citations=[n], quote=finding
    )


def _rule_sentence(n: int, item: LandscapeItem) -> SummarySentence:
    if item.kind == "patent":
        what, detail = "Patent", item.metric
    else:
        kind, _, agency = (item.metric or "Federal rule").partition(" · ")
        what = {"Rule": "Final rule", "Proposed Rule": "Proposed rule"}.get(kind, kind)
        detail = agency or None
    context = ", ".join(str(x) for x in (item.year, detail) if x)
    label = f"{what} ({context})" if context else what
    return SummarySentence(text=f"{label}: {_quoted(item.title)}", citations=[n], quote=item.title)


# (lead, kinds, how many sentences, sentence builder, whether the most-engaged results lead)
_SOURCE_SECTIONS = (
    ("Competitive landscape", ("product",), 4, _product_sentence, True),
    ("Funding and market activity", ("funding", "company", "grant"), 4, _money_sentence, False),
    ("Customer pain points", ("complaint",), 3, _complaint_sentence, False),
    ("Market conversation", ("discussion",), 2, _thread_sentence, False),
    ("Market sizing", ("market",), 1, _market_sentence, False),
    ("Demand signals", ("signal", "adoption"), 3, _market_sentence, True),
    ("Research evidence", ("research", "trial"), 3, _paper_sentence, False),
    ("Regulatory and IP considerations", ("regulation", "patent"), 2, _rule_sentence, False),
)


def summarize_from_sources(items: list[LandscapeItem]) -> list[SummaryParagraph]:
    """Built only from the sources' own words (no AI): who does it, who funds it, what customers
    complain about, what people discuss, the market's size, what research shows, which rules apply."""
    numbered = list(enumerate(items, start=1))
    paragraphs: list[SummaryParagraph] = []
    for lead, kinds, limit, build, by_traction in _SOURCE_SECTIONS:
        matches = [(n, i) for n, i in numbered if i.kind in kinds]
        if by_traction:
            matches.sort(key=lambda pair: (-traction(pair[1]), pair[0]))
        sentences = [s for s in (build(n, i) for n, i in matches) if s][:limit]
        if sentences:
            paragraphs.append(SummaryParagraph(lead=lead, sentences=sentences))

    ideas = [(n, i) for n, i in numbered if i.kind == "idea"][:2]
    if ideas:
        names = " and ".join(_quoted(item.title) for _, item in ideas)
        paragraphs.append(
            SummaryParagraph(
                lead="Related ideas on Manifest",
                sentences=[
                    SummarySentence(
                        text=f"Other founders have published {names}.",
                        citations=[n for n, _ in ideas],
                    )
                ],
            )
        )
    return paragraphs


_SUMMARY_PROMPT = """You are a partner at a startup incubator who has built and sold companies, writing with a senior market researcher. Write the market assessment a founder would take into a pitch deck: who competes, how the market is moving, where the opening is and how to win it. Use the register of a professional market memo: precise, neutral and evidence-led, in plain English with no slang, hype or filler.

Idea (the founder's note):
{idea}

Numbered sources (use only these; never invent facts, names, numbers or sources). Each line gives its source and kind:
{sources}

Write these sections in this order, with exactly these leads, skipping any the sources cannot support:
1. "Executive summary": two sentences: how contested the market is, and the most credible opening for this idea.
2. "Competitive landscape": the direct competitors, with traction where a source shows it (ratings, stars, points, filings).
3. "Substitutes and status quo": what customers use or do today instead (manual workarounds, adjacent products).
4. "Funding and market activity": capital raised, public incumbents and their revenue and growth (SEC filings), and federal grants or contracts (USAspending), and what they indicate about the market.
5. "Customer pain points": the unmet needs and complaints in reviews and discussions, quoted briefly.
6. "Market sizing and demand": industry counts (US Census), incumbents' revenue, public interest over time (Wikipedia readership; read a fall with care, since Wikipedia readership has declined across many topics), developer adoption (npm downloads) and research on how many people have this need. No figures a source does not give.
7. "Why now": what has changed (technology, behaviour, regulation, cost) that makes this timely, from the sources.
8. "Regulatory and IP considerations": rules, FDA clearances, clinical studies or patents that could slow, block or shape the product, and what a newcomer would need to clear.
9. "White space": the gap the evidence points to. State that it is your assessment.
10. "Differentiation and defensibility": how this idea could stand apart (the customer segment to start with, the wedge, the pricing or business model, the workflow) and what could make the advantage durable (proprietary data, network effects, distribution, switching costs). Name the competitors it must beat on each point.
11. "Positioning for the pitch deck": a one-sentence positioning statement ("For [segment] who [need], [idea] is a [category] that [benefit]; unlike [named competitor], it [differentiator].") and the two axes the competition slide should compare on, with where the leading competitors sit.
12. "Key risks and open questions": the assumptions most likely to be wrong, and what the founder must believe for this to work.
13. "Recommended next steps": the two or three cheapest experiments that would test those assumptions (whom to ask, what to measure, what result would change the plan).

Return JSON only:
{{"paragraphs": [{{"lead": "Executive summary", "sentences": [{{"text": "One sentence.", "citations": [1, 3], "quote": "exact words copied from the first cited source's title or snippet"}}]}}]}}

Rules: every factual sentence cites at least one source number. Sections 1 and 9 to 13 are your professional judgement: cite the evidence they rest on where there is some, and never present judgement as fact. Quotes are copied exactly from the source text. At most 3 sentences a section, each concise and specific. State numbers only when a source gives them. No forecasts of returns, never call an idea "investable" or "investor-ready", and never suggest investing."""


# The brief reads more evidence now that the landscape spans markets, money and rules.
AI_SOURCES = 28


def _source_block(items: list[LandscapeItem]) -> str:
    lines = []
    for n, item in enumerate(items, start=1):
        meta = " · ".join(str(x) for x in (item.source, item.kind, item.year, item.metric) if x)
        lines.append(f"[{n}] {item.title} ({meta})\n    {item.snippet or ''}")
    return "\n".join(lines)


def _clean_ai_summary(data: Any, items: list[LandscapeItem]) -> list[SummaryParagraph]:
    paragraphs: list[SummaryParagraph] = []
    for raw in (data or {}).get("paragraphs", [])[:13]:
        sentences = []
        for s in raw.get("sentences", [])[:4]:
            text = str(s.get("text") or "").strip()
            cites = [int(c) for c in s.get("citations", []) if str(c).isdigit()]
            cites = [c for c in cites if 1 <= c <= len(items)]
            if not text:
                continue
            quote = str(s.get("quote") or "").strip() or None
            if quote and cites:
                source = items[cites[0] - 1]
                haystack = f"{source.title} {source.snippet or ''}".lower()
                quote = quote if quote.lower() in haystack else None
            sentences.append(SummarySentence(text=text, citations=cites, quote=quote))
        if sentences:
            paragraphs.append(
                SummaryParagraph(lead=str(raw.get("lead") or "").strip(), sentences=sentences)
            )
    return paragraphs


async def summarize_with_ai(idea: str, items: list[LandscapeItem]) -> list[SummaryParagraph]:
    """A written read of the sources with the founder's own OpenAI key."""
    from app.services.ai.layer import shared_ai_layer

    prompt = _SUMMARY_PROMPT.format(
        idea=_clip(idea, 1500), sources=_source_block(items[:AI_SOURCES])
    )
    data = await asyncio.to_thread(
        shared_ai_layer().generate_structured_response, [{"role": "user", "content": prompt}]
    )
    return _clean_ai_summary(data, items[:AI_SOURCES])
