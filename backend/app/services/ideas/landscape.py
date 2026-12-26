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
import html
import os
import re
from collections import Counter
from dataclasses import dataclass, field
from datetime import date
from typing import Any

import httpx
from app.services.ideas import landscape_insight, market_size, market_sources, public_data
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
        "imagine",
        "case",
        "yes",
        "ones",
        "proven",
        "improves",
        "improve",
        "existing",
        "newer",
        "running",
        "run",
        "process",
        "against",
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
        "never",
        "always",
        "anything",
        "everything",
        "nothing",
        "tells",
        "tell",
        "already",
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


OPENING_WORDS = 50
_ML = re.compile(r"\bML\b")  # too short to be a search word, and searched for in full


def _coined_name(title: str, text: str) -> str:
    """A one-word title the note only ever writes as a name ("LabLoop"), or "".

    No public source knows a name the founder just made up, so it must not steer the search."""
    name = plain_text(title).strip()
    if not re.fullmatch(r"[A-Za-z][A-Za-z0-9]{2,}", name):
        return ""
    said = re.findall(rf"(?<![A-Za-z0-9]){name}(?![A-Za-z0-9])", plain_text(text), re.IGNORECASE)
    is_name = said and all(word[0].isupper() for word in said)
    return name.lower() if is_name and any(word[1:] != word[1:].lower() for word in said) else ""


def extract_terms(text: str, title: str = "", limit: int = MAX_TERMS) -> list[str]:
    """The note's most telling phrases and words, most important first.

    Two-word phrases ("voice notes", "meal planning") lead, because keyword
    search engines match them far more precisely than single words.
    """
    if (title or "").strip().lower() in PLACEHOLDER_TITLES:
        title = ""
    name = _coined_name(title, text)
    counts: Counter[str] = Counter()
    pairs: Counter[str] = Counter()
    order: dict[str, int] = {}
    text = _ML.sub("machine learning", plain_text(text))
    # A note says what the idea is first and argues for it later, so its opening counts twice.
    opening = " ".join(text.split()[:OPENING_WORDS])
    for weight, source in ((2, title), (1, opening), (1, text)):
        words = ["" if word == name else word for word in _words(source)]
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
            # Studies from the last 20 years, not scanned receipts and other archive records.
            "filter": "type:article|review|preprint|book-chapter|dissertation,"
            f"from_publication_date:{date.today().year - 20}-01-01",
            "per-page": PER_SOURCE * 3,
            **public_data.openalex_key(),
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


# "I've never had an issue with it" shares the words of a complaint and says the opposite.
_CONTENT = re.compile(
    r"\b(never|not|haven'?t|didn'?t|don'?t|no|without)\b( \w+){0,3} (issues?|problems?|complaints?|trouble)\b",
    re.IGNORECASE,
)
_FRUSTRATION = re.compile(
    r"\b(i|we|my|our)\b.*\b(wish|hate|struggl\w*|annoy\w*|frustrat\w*|tedious|hard to|too much"
    r"|gave up|stopped using|waste\w*|can'?t|never|expensive|pain)\b",
    re.IGNORECASE,
)


def _complains(text: str) -> bool:
    return bool(_FRUSTRATION.search(_CONTENT.sub("", text)))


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


async def _hacker_news_comments(client: httpx.AsyncClient, query: str) -> list[LandscapeItem]:
    """People describing the problem in their own words, not announcing a product."""
    response = await client.get(
        "https://hn.algolia.com/api/v1/search",
        params={"query": query, "tags": "comment", "hitsPerPage": PER_SOURCE * 3},
    )
    response.raise_for_status()
    items = []
    for hit in response.json().get("hits", []):
        text = html.unescape(re.sub(r"<[^>]+>", " ", hit.get("comment_text") or ""))
        sentences = re.split(r"(?<=[.!?])\s+", re.sub(r"\s+", " ", text).strip())
        # The sentence with the frustration in it; a comment without one says little here.
        said = next((s for s in sentences if _complains(s) and len(s) >= 40), None)
        story = hit.get("story_title") or ""
        if not said or not hit.get("objectID") or "hiring" in story.lower():
            continue
        items.append(
            LandscapeItem(
                kind="complaint",
                title=story or "Hacker News comment",
                source="Hacker News comments",
                url=f"https://news.ycombinator.com/item?id={hit['objectID']}",
                snippet=_clip(said, 260),
                year=_year(hit.get("created_at")),
                metric="comment",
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
    url = "https://api.github.com/search/repositories"
    params = {"q": query, "sort": "stars", "order": "desc", "per_page": PER_SOURCE}
    response = await client.get(url, params=params, headers=_github_headers())
    if response.status_code == 401:  # an expired token shouldn't hide what anyone can search
        logger.warning("[landscape] GitHub rejected this server's token; searching without it")
        response = await client.get(url, params=params)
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
    ("Hacker News comments", _hacker_news_comments, 2, "filter"),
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
# Where the problem behind the idea shows up: products, people's words and research.
_ANGLE_SOURCES = ("App Store", "Hacker News", "Hacker News comments", "GitHub", "OpenAlex")
PER_ANGLE = 2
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


KNOWN_APP = 200  # ratings; below this an app rarely has reviews to learn from


async def _known_apps(client: httpx.AsyncClient, terms: list[str]) -> list[LandscapeItem]:
    """The two most-rated apps for the note's own phrases. The closest apps can all be new ones
    nobody has reviewed, while the pain is written under the ones people already use."""
    phrases = [term for term in terms if " " in term][:3]
    found = await asyncio.gather(
        *(market_sources.app_store(client, phrase) for phrase in phrases), return_exceptions=True
    )
    known = {
        app.url: app
        for phrase, apps in zip(phrases, found, strict=True)
        if isinstance(apps, list)
        for app in apps
        if _names_topic(app, [phrase]) and market_sources.rating_count(app) >= KNOWN_APP
    }
    return sorted(known.values(), key=market_sources.rating_count, reverse=True)[:2]


async def _follow_ups(
    client: httpx.AsyncClient, items: list[LandscapeItem], terms: list[str]
) -> tuple[list[SourceStatus], list[LandscapeItem]]:
    """Sources that build on the first round: reviews of the apps found, when each competitor
    went online, and the size of the closest industry."""
    # Reviews of the closest apps, so what people say is about the products being compared.
    apps = [item for item in items if item.source == "App Store"]
    apps = sorted(apps, key=lambda item: _closeness(item, terms), reverse=True)[:6]
    statuses: list[SourceStatus] = []

    known: list[LandscapeItem] = []

    async def reviews():
        if not any(market_sources.rating_count(app) >= KNOWN_APP for app in apps):
            known.extend(await _known_apps(client, terms))
        asked = [*known, *apps]
        return await market_sources.app_reviews(client, asked) if asked else []

    async def census():
        return await market_sources.census_market(client, terms)

    found_reviews, archive_ok, market, revenue_ok, interest, papers = await asyncio.gather(
        reviews(),
        market_sources.add_launch_years(client, items),
        census(),
        public_data.add_company_revenue(client, items),
        public_data.wikipedia_interest(client, items),
        public_data.papers_by_year(client, terms),
        return_exceptions=True,
    )
    extra: list[LandscapeItem] = list(known)
    if apps or known:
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
    if any(" " in term for term in terms):
        ok = not isinstance(papers, Exception)
        papers_list = papers if ok else []
        statuses.append(SourceStatus("OpenAlex by year", ok, len(papers_list)))
        extra += papers_list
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


async def _search_angles(
    client: httpx.AsyncClient, angles: list[str]
) -> list[tuple[SourceStatus, list[LandscapeItem]]]:
    """The problem in other words: a few results each, judged against their own words."""
    asked = [(angle, s) for angle in angles for s in _SOURCES if s[0] in _ANGLE_SOURCES]
    results = await asyncio.gather(
        *(
            _ask(client, name, fetch, [angle], [angle], mode)
            for angle, (name, fetch, _, mode) in asked
        )
    )
    return [(status, items[:PER_ANGLE]) for status, items in results]


async def search_landscape(
    text: str,
    title: str = "",
    query: str | None = None,
    client: httpx.AsyncClient | None = None,
    angles: list[str] | None = None,
    market: dict[str, Any] | None = None,
) -> Landscape:
    """Search every public source at once. ``query`` overrides the terms taken from the note;
    ``angles`` add searches for the underlying problem in other words, ``market`` is AI's choice
    of the published numbers closest to it."""
    terms = extract_terms(query, limit=8) if query and query.strip() else extract_terms(text, title)
    landscape = Landscape(query=(query or "").strip() or " ".join(terms), terms=terms)
    if not terms:
        return landscape

    owns_client = client is None
    client = client or httpx.AsyncClient(
        timeout=TIMEOUT_SECONDS, headers={"User-Agent": USER_AGENT}, follow_redirects=True
    )
    try:
        results, extra = await asyncio.gather(
            asyncio.gather(
                *(
                    _ask(client, name, fetch, terms[:width], terms, mode)
                    for name, fetch, width, mode in _active_sources()
                )
            ),
            _search_angles(client, angles or []),
        )
        found = [item for _, items in results for item in items]
        if not found and not any(items for _, items in extra):
            # Nothing mentions enough of the note at once: search each of its phrases alone.
            extra = await _search_angles(client, [t for t in terms if " " in t] or terms[:2])
            found = [item for _, items in extra for item in items]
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
    by_name = {status.name: status for status in landscape.sources}
    for status, items in extra:
        for item in items:
            key = (item.url or item.title).lower().rstrip("/")
            if key not in seen:
                seen.add(key)
                landscape.items.append(item)
                by_name[status.name].count += 1
    size = market_size.market(f"{title}\n{text}", market)
    landscape.sources.append(SourceStatus(size.source, True, 1))
    landscape.items.append(size)
    landscape.sources.extend(follow_statuses)
    landscape.items.extend(follow_items)
    return landscape


def found_anything(landscape: Landscape) -> bool:
    """More than the market size, which every idea has."""
    return any(item.source != market_size.SOURCE for item in landscape.items)


def as_dict(landscape: Landscape) -> dict[str, Any]:
    """Cache-friendly form."""
    return {
        "query": landscape.query,
        "terms": landscape.terms,
        "items": [item.__dict__ for item in landscape.items],
        "sources": [status.__dict__ for status in landscape.sources],
    }


def from_dict(data: dict[str, Any]) -> Landscape:
    return Landscape(
        query=data["query"],
        terms=data["terms"],
        items=[LandscapeItem(**item) for item in data["items"]],
        sources=[SourceStatus(**status) for status in data["sources"]],
    )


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
    "Hacker News comments",
    "Bureau of Labor Statistics",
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


_QUOTE_MARKS = "\"'“”‘’"


def _quoted(title: str) -> str:
    """“Title”, without doubling quotes a title already carries."""
    inner = title.strip().strip(_QUOTE_MARKS).strip()
    return f"“{inner}”"


# Short words real English uses; anything else that short is usually a fragment of a broken word.
_SHORT_WORDS = frozenset(
    "a i an as at be by do go he if in is it me my no of on or so to up us we vs".split()
)


def _garbled(text: str) -> bool:
    """Scanned abstracts sometimes break words apart ('the ef fect of the fee ding')."""
    words = re.findall(r"[A-Za-z]+", text)
    fragments = [w for w in words if len(w) <= 2 and w.lower() not in _SHORT_WORDS]
    return len(fragments) >= 4 and len(fragments) / max(len(words), 1) > 0.12


# The pictures and source cards carry ratings, amounts and dates; these sentences only say what
# they mean, so none of them needs brackets.
Found = list[tuple[int, LandscapeItem]]


def _sentence(text: str, cited: Found, quote: str | None = None) -> SummarySentence:
    return SummarySentence(text=text, citations=[n for n, _ in cited], quote=quote)


_COMPANY_SUFFIX = re.compile(r",? (inc|llc|ltd|corp|co)\.?$", re.IGNORECASE)


def _names(found: Found) -> str:
    names = [_COMPANY_SUFFIX.sub("", landscape_insight.short_name(i)) for _, i in found]
    names = [re.sub(r"^The (?=\w)", "the ", name) for name in names]
    return landscape_insight.join_words(list(dict.fromkeys(names)))


def _titles(found: Found) -> str:
    return landscape_insight.join_words([_quoted(_clip(i.title, 90) or "") for _, i in found])


def _say_products(found: Found) -> list[SummarySentence]:
    ranked = sorted(found, key=lambda pair: -traction(pair[1]))
    apps = [pair for pair in ranked if pair[1].source == "App Store"]
    first, *rest = (apps if len(apps) > 1 else ranked)[:4]
    name = landscape_insight.short_name(first[1])
    said = [_sentence(f"{name} looks like the most used option nearby", [first], first[1].title)]
    if rest:
        said.append(_sentence(f"{_names(rest)} come{'s' * (len(rest) == 1)} next", rest))
    return said


def _say_money(found: Found) -> list[SummarySentence]:
    said = []
    for kind, words in (
        ("grant", "Federal money has gone to {}"),
        ("funding", "{} filed to raise money from the public"),
        ("company", "It also comes up in filings from {}"),
    ):
        some = list({i.title: (n, i) for n, i in reversed(found) if i.kind == kind}.values())
        some = sorted(some, key=lambda pair: pair[0])[:2]
        if some:
            text = words.format(_names(some))
            said.append(_sentence(text[:1].upper() + text[1:], some))
    return said


def _readable(text: str) -> bool:
    """Mostly Latin letters: the panel is in English, and so is the search."""
    letters = [c for c in text if c.isalpha()]
    return sum(c < "\u0250" for c in letters) > len(letters) * 0.8


def _say_complaints(found: Found) -> list[SummarySentence]:
    said = []
    for n, item in found:
        words = landscape_insight.complaint_words(item, 130)
        if len(words) < 25 or not _readable(words):  # "Watch Apple" says nothing useful
            continue
        article = "An" if (item.topic or "")[:1].lower() in "aeiou" else "A"
        who = f"{article} {item.topic} user" if item.topic else "Someone on Hacker News"
        said.append(_sentence(f"{who} wrote {_quoted(words)}", [(n, item)], words.rstrip("…")))
    return said[:2]


def _say_threads(found: Found) -> list[SummarySentence]:
    top = sorted(found, key=lambda pair: -traction(pair[1]))[:2]
    return [_sentence(f"On Hacker News, people discussed {_titles(top)}", top, top[0][1].title)]


def _say_market(found: Found) -> list[SummarySentence]:
    return [
        _sentence(re.sub(r"\s*\([^)]*\)", "", item.snippet or item.title), [(n, item)])
        for n, item in found[:2]
    ]


def _say_interest(found: Found) -> list[SummarySentence]:
    said = []
    for n, item in found:
        text = item.title
        if item.kind == "adoption":
            text = f"The {item.title} package gets {item.metric} on npm"
        elif item.source == "Wikipedia page views":
            change = re.search(r"(up|down) \d+%", item.snippet or "")
            text = item.title.replace(": ", " gets ", 1)
            text += f", {change.group(0)} on the year before" if change else ""
        elif item.snippet:
            before = re.search(r"[\d,]*\d", item.snippet)
            text += f", against {before.group(0)} the year before" if before else ""
        said.append(_sentence(text, [(n, item)], item.title))
    return said[:3]


def _say_research(found: Found) -> list[SummarySentence]:
    # A title alone says little, so papers with an abstract lead.
    top = sorted(found, key=lambda pair: not pair[1].snippet or _garbled(pair[1].snippet))[:2]
    return [_sentence(f"Worth a look: {_titles(top)}", top, top[0][1].title)]


def _say_rules(found: Found) -> list[SummarySentence]:
    said = []
    for n, item in found[:2]:
        when, title = f" in {item.year}" if item.year else "", _quoted(_clip(item.title, 90) or "")
        metric = item.metric or ""
        if metric.startswith("FDA 510(k)"):
            text = f"The FDA cleared {title}{when}"
        elif item.kind == "patent":
            text = f"A patent covers {title}"
        else:
            verb = "proposed" if metric.startswith("Proposed") else "published"
            text = f"Regulators {verb} {title}{when}"
        said.append(_sentence(text, [(n, item)], item.title))
    return said


# (how the paragraph opens, the evidence it covers, how it's said)
_MONEY = ("funding", "company", "grant")
_SOURCE_SECTIONS = (
    ("", ("market",), _say_market),
    ("", ("product",), _say_products),
    ("There's money moving around this too", _MONEY, _say_money),
    ("People aren't fully happy with what they have", ("complaint",), _say_complaints),
    ("", ("discussion",), _say_threads),
    ("There are some signs of interest", ("signal", "adoption"), _say_interest),
    ("Researchers have looked at this as well", ("research", "trial"), _say_research),
    ("A few rules and patents to know about", ("regulation", "patent"), _say_rules),
)


def summarize_from_sources(
    items: list[LandscapeItem], terms: list[str] | None = None, said: set[int] | None = None
) -> list[SummaryParagraph]:
    """Built only from the sources' own words (no AI): who does it, who funds it, what customers
    complain about, what people discuss, the market's size, what research shows, which rules apply.
    ``said`` holds the reviews the opening already quotes."""
    numbered = list(enumerate(items, start=1))
    paragraphs: list[SummaryParagraph] = []
    for lead, kinds, say in _SOURCE_SECTIONS:
        found = [(n, i) for n, i in numbered if i.kind in kinds]
        if kinds == _MONEY and terms:
            found = [(n, i) for n, i in found if _on_topic(i, terms)]
        if kinds == ("complaint",):
            found = [(n, i) for n, i in found if n not in (said or set())]
        if "research" in kinds and terms:
            found = [(n, i) for n, i in found if _names_topic(i, terms)]
        sentences = say(found) if found else []
        if sentences:
            paragraphs.append(SummaryParagraph(lead=lead, sentences=sentences))

    ideas = [(n, i) for n, i in numbered if i.kind == "idea"][:2]
    if ideas:
        names = " and ".join(_quoted(item.title) for _, item in ideas)
        paragraphs.append(
            SummaryParagraph(
                lead="You're not the only one here thinking about it",
                sentences=[
                    SummarySentence(
                        text=f"Other founders have published {names}.",
                        citations=[n for n, _ in ideas],
                    )
                ],
            )
        )
    return paragraphs


# The brief reads more evidence now that the landscape spans markets, money and rules.
AI_SOURCES = 28


def _source_block(items: list[LandscapeItem]) -> str:
    lines = []
    for n, item in enumerate(items, start=1):
        meta = " · ".join(str(x) for x in (item.source, item.kind, item.year, item.metric) if x)
        facts = landscape_insight.review_facts(item)
        about = " ".join(x for x in (item.snippet, facts) if x)
        lines.append(f"[{n}] {item.title} ({meta})\n    {about}")
    return "\n".join(lines)


def _clean_ai_summary(data: Any, items: list[LandscapeItem]) -> list[SummaryParagraph]:
    paragraphs: list[SummaryParagraph] = []
    for raw in (data or {}).get("paragraphs", [])[:4]:
        sentences = []
        for s in raw.get("sentences", [])[:4]:
            text = str(s.get("text") or "").strip()
            cites = [int(c) for c in s.get("citations", []) if str(c).isdigit()]
            cites = [c for c in cites if 1 <= c <= len(items)]
            if not text or not landscape_insight.supported_numbers(text, cites, items):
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


async def _ask_model(prompt: str) -> Any:
    from app.services.ai.layer import shared_ai_layer

    return await asyncio.to_thread(
        shared_ai_layer().generate_structured_response, [{"role": "user", "content": prompt}]
    )


async def problem_angles(idea: str) -> tuple[list[str], dict[str, Any] | None]:
    """Two general searches for the problem behind the note, and the published market closest to
    it, chosen by AI."""
    data = await _ask_model(
        landscape_insight.ANGLES_PROMPT.format(
            idea=_clip(idea, 1500), markets=market_size.choices()
        )
    )
    pick = market_size.clean_pick(data.get("market")) if isinstance(data, dict) else None
    return landscape_insight.clean_angles(data), pick


async def ask_for_read(idea: str, items: list[LandscapeItem]) -> Any:
    """The model's raw read of the sources, in one call on the founder's own OpenAI key."""
    return await _ask_model(
        landscape_insight.INSIGHT_PROMPT.format(
            idea=_clip(idea, 1500), sources=_source_block(items[:AI_SOURCES])
        )
    )


def check_read(
    data: Any, items: list[LandscapeItem], said: str
) -> tuple[landscape_insight.Insight, list[SummaryParagraph]]:
    """What survives checking against the sources. ``said`` is the founder's own words."""
    read = items[:AI_SOURCES]
    terms = extract_terms(said)
    insight = landscape_insight.clean_insight(
        data,
        read,
        said,
        lambda item: _on_topic(item, terms),
        landscape_insight.gap_from_reviews(items, terms),
    )
    return insight, _clean_ai_summary(data, read)


def read_from_sources(
    items: list[LandscapeItem], sources: list[SourceStatus], terms: list[str]
) -> landscape_insight.Insight:
    """Closeness to the idea decides what leads; how many people use it only breaks ties."""
    return landscape_insight.insight_from_sources(
        items,
        sources,
        lambda item: (_closeness(item, terms), traction(item)),
        lambda item: _on_topic(item, terms),
        terms,
        lambda item: _names_topic(item, terms),
    )


def _on_topic(item: LandscapeItem, terms: list[str]) -> bool:
    """Mentions the note's main subject, or two of its others: money for something that shares one
    phrase ("meal plan" in a dormitory contract) says nothing about this market."""
    text = f"{item.title} {item.snippet or ''}".lower()
    topics = list(dict.fromkeys(frozenset(_stem(w) for w in term.split()) for term in terms))
    hits = [all(re.search(rf"\b{re.escape(stem)}", text) for stem in topic) for topic in topics]
    return bool(hits) and (hits[0] or sum(hits) > 1)


def _names_topic(item: LandscapeItem, terms: list[str]) -> bool:
    """One of the note's phrases appears intact. Papers share loose words with anything: "calm" and
    "habit" are both in a study of traffic calming."""
    phrases = [term for term in terms if " " in term]
    text = f"{item.title} {item.snippet or ''}".lower()
    found = (r"\W+".join(rf"{re.escape(_stem(w))}\w*" for w in term.split()) for term in phrases)
    return not phrases or any(re.search(rf"\b{pattern}", text) for pattern in found)


def _closeness(item: LandscapeItem, terms: list[str]) -> int:
    """Shared words, the title's counting double, with what a review or trend is about included."""
    about = LandscapeItem(item.kind, f"{item.title} {item.topic or ''}", item.source)
    about.snippet = item.snippet
    return relevance(about, terms)[1]
