"""Idea landscape: who else is building this, what research exists and what people say.

Works with no AI key. It derives search terms from the note, asks free public
sources in parallel and returns plain, cited results. Every result carries its
source, so the founder can see where it came from and change the search.

Sources (fixed hosts, no keys): OpenAlex (research), Hacker News (launches and
discussion), GitHub (open-source products), Wikipedia (concepts and companies).
Published Manifest ideas are added by the resolver, which owns database access.
"""

from __future__ import annotations

import asyncio
import re
from collections import Counter
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

import httpx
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
class LandscapeItem:
    kind: str  # research | discussion | product | concept | idea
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


async def _github(client: httpx.AsyncClient, query: str) -> list[LandscapeItem]:
    response = await client.get(
        "https://api.github.com/search/repositories",
        params={"q": query, "sort": "stars", "order": "desc", "per_page": PER_SOURCE},
        headers={"Accept": "application/vnd.github+json"},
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


# (name, fetcher, how many terms its search takes well: keyword APIs need few words)
_SOURCES = (
    ("OpenAlex", _openalex, 4),
    ("Hacker News", _hacker_news, 2),
    ("GitHub", _github, 2),
    ("Wikipedia", _wikipedia, 2),
)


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
    kept = []
    for item in ranked:
        hits = relevance(item, terms)[0]
        if hits >= floor and about_the_note(item, hits):
            kept.append(item)
    return kept


async def _ask(
    client, name, fetch, query_terms: list[str], all_terms: list[str]
) -> tuple[SourceStatus, list[LandscapeItem]]:
    """Ask one source; while it finds little, widen the search with fewer words."""
    attempts = [query_terms, query_terms[:2], *([term] for term in all_terms[:3])]
    attempts = [a for i, a in enumerate(attempts) if a and a not in attempts[:i]]
    try:
        kept: list[LandscapeItem] = []
        for attempt in attempts:
            found = _relevant(await fetch(client, " ".join(attempt)), all_terms, attempt)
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
            *(_ask(client, name, fetch, terms[:width], terms) for name, fetch, width in _SOURCES)
        )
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

SOURCE_ORDER = ("Manifest", "Hacker News", "GitHub", "OpenAlex", "Wikipedia")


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


def summarize_from_sources(items: list[LandscapeItem]) -> list[SummaryParagraph]:
    """Built only from the sources' own words (no AI): who does it, what people say, what research shows."""
    numbered = list(enumerate(items, start=1))
    paragraphs: list[SummaryParagraph] = []

    # Launches people voted on read as real products; repos follow.
    products = sorted(
        [(n, i) for n, i in numbered if i.kind == "product"],
        key=lambda pair: (pair[1].source != "Hacker News", pair[0]),
    )[:3]
    if products:
        sentences = []
        for n, item in products:
            detail = _first_sentence(item.snippet) if item.source == "GitHub" else None
            if item.source == "Hacker News":
                rest = item.title[len(_product_name(item)) :].strip(" –—-")
                detail = rest or None
            name = _product_name(item)
            if detail and detail.lower().startswith(name.lower()):
                detail = detail[len(name) :].lstrip(" :–—-") or None
            quote = detail or item.title
            text = f"{name}: {detail}" if detail else item.title
            if item.metric:
                text = f"{text} ({item.metric})"
            sentences.append(SummarySentence(text=text, citations=[n], quote=quote))
        paragraphs.append(SummaryParagraph(lead="Already out there", sentences=sentences))

    threads = [(n, i) for n, i in numbered if i.kind == "discussion"][:2]
    if threads:
        paragraphs.append(
            SummaryParagraph(
                lead="What people discuss",
                sentences=[
                    SummarySentence(
                        text=_quoted(item.title) + (f" drew {item.metric}" if item.metric else ""),
                        citations=[n],
                        quote=item.title,
                    )
                    for n, item in threads
                ],
            )
        )

    papers = [(n, i) for n, i in numbered if i.kind == "research" and i.snippet][:2]
    if papers:
        sentences = []
        for n, item in papers:
            finding = _first_sentence(item.snippet, 130)
            year = f"{item.year} " if item.year else ""
            sentences.append(
                SummarySentence(
                    text=f"A {year}study: {finding}",
                    citations=[n],
                    quote=finding,
                )
            )
        paragraphs.append(SummaryParagraph(lead="What research shows", sentences=sentences))

    ideas = [(n, i) for n, i in numbered if i.kind == "idea"][:2]
    if ideas:
        names = " and ".join(_quoted(item.title) for _, item in ideas)
        paragraphs.append(
            SummaryParagraph(
                lead="On Manifest",
                sentences=[
                    SummarySentence(
                        text=f"Other founders have published {names}",
                        citations=[n for n, _ in ideas],
                    )
                ],
            )
        )
    return paragraphs


_SUMMARY_PROMPT = """You help a founder understand the market around their idea, the way a sharp analyst would brief them.

Idea (the founder's note):
{idea}

Numbered sources (use only these; never invent facts, names, numbers or sources):
{sources}

Write 3 to 5 short paragraphs a customer and a founder would want answered, in this order where the sources support it:
1. "Already out there": who already solves this and how (name products).
2. "How they differ": price, approach, audience or traction, only where a source says so.
3. "What customers care about": needs, complaints or risks people raise.
4. "What research shows": findings from papers.
5. "Where there's room": the gap the sources suggest for this idea (say plainly if it is your inference).

Return JSON only:
{{"paragraphs": [{{"lead": "Already out there", "sentences": [{{"text": "One plain sentence.", "citations": [1, 3], "quote": "exact words copied from the first cited source's title or snippet"}}]}}]}}

Rules: every sentence cites at least one source number unless it is the "Where there's room" inference; quotes must be copied exactly from the source text; sentences are short and concrete; no hype."""


def _source_block(items: list[LandscapeItem]) -> str:
    lines = []
    for n, item in enumerate(items, start=1):
        meta = " · ".join(str(x) for x in (item.source, item.year, item.metric) if x)
        lines.append(f"[{n}] {item.title} ({meta})\n    {item.snippet or ''}")
    return "\n".join(lines)


def _clean_ai_summary(data: Any, items: list[LandscapeItem]) -> list[SummaryParagraph]:
    paragraphs: list[SummaryParagraph] = []
    for raw in (data or {}).get("paragraphs", [])[:5]:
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

    prompt = _SUMMARY_PROMPT.format(idea=_clip(idea, 1500), sources=_source_block(items[:16]))
    data = await asyncio.to_thread(
        shared_ai_layer().generate_structured_response, [{"role": "user", "content": prompt}]
    )
    return _clean_ai_summary(data, items[:16])
