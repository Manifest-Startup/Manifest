"""Startup and investing shorts from Open Media, ranked for each person (ADR 0028).

Pitch Shorts shows Open Media's short videos (Open Media's own posts and the open networks
it reads: Lens, Farcaster, Bluesky, Mastodon, Nostr, Hive, DeSo) next to Manifest founders'
pitch clips, and only the ones about startups, fundraising, investing or building a company.

How a short gets into someone's feed, in four stages:

1. **Candidates.** A shared pool, refreshed in the background, built from Open Media's public
   search ("videos about startups", "videos about venture capital", ...). Search reads every
   network live and takes ~10 s, so the pool is cached and served stale while it refreshes.
2. **Topic filter.** A transparent, weighted lexicon scores how much a short is about each
   topic (title words count more). Below ``MIN_FIT`` it is dropped; unsafe words drop it,
   spam words push it down.
3. **Score.** relevance x freshness x engagement x quality x personal fit x source prior x a
   small daily jitter. Personal fit comes from the viewer's own ideas (their titles, summaries
   and tags), so a founder working on a fintech idea sees more fintech shorts.
4. **Variety.** A greedy re-rank keeps one author from appearing twice within three shorts,
   breaks up long runs from one network, and alternates topics.

Every short carries a plain reason ("Fundraising · close to your idea “Ledgerly”"), so the
ranking is explainable. No model, embeddings or watch tracking: everything here is cheap,
deterministic and testable.
"""

from __future__ import annotations

import hashlib
import math
import re
import threading
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from typing import Any

from app.services.integrations.open_media import clips
from app.services.integrations.open_media.client import OpenMediaError
from app.services.shared.cache import cache_get, cache_set
from app.utils.logger import logger

# -- topics -------------------------------------------------------------------------------

TOPIC_LABELS = {
    "startups": "Startups",
    "fundraising": "Fundraising",
    "investing": "Investing",
    "building": "Building a company",
    "pitch": "Founder pitch",
}

# (pattern, topic, weight). Patterns are matched case-insensitively on word boundaries,
# so hashtags (#startup) count too.
_LEXICON: tuple[tuple[str, str, float], ...] = (
    # startups
    (r"start-?ups?", "startups", 3.0),
    (r"(co-?)?founders?", "startups", 3.0),
    (r"founding team", "startups", 2.5),
    (r"entrepreneur(s|ship|ial)?", "startups", 3.0),
    (r"y ?combinator|yc", "startups", 3.0),
    (r"accelerators?", "startups", 2.5),
    (r"incubators?", "startups", 2.5),
    (r"demo day", "startups", 3.0),
    (r"indie ?hackers?", "startups", 2.5),
    (r"bootstrap(ped|ping)?", "startups", 2.5),
    (r"product[- ]market fit|pmf", "startups", 3.0),
    (r"mvp", "startups", 2.0),
    (r"hackathons?", "startups", 1.5),
    (r"unicorns?", "startups", 1.0),
    # fundraising
    (r"venture capital(ists?)?", "fundraising", 3.0),
    (r"vcs?", "fundraising", 2.5),
    (r"pre-?seed", "fundraising", 3.0),
    (r"seed (round|funding|stage)", "fundraising", 3.0),
    (r"series [abc]", "fundraising", 3.0),
    (r"angel invest(or|ors|ing)", "fundraising", 3.0),
    (r"fund-?rais(e|es|ed|ing)", "fundraising", 3.0),
    (r"raised \$?\d", "fundraising", 2.5),
    (r"term sheets?", "fundraising", 3.0),
    (r"cap table", "fundraising", 3.0),
    (r"valuations?", "fundraising", 2.0),
    (r"pitch ?decks?", "fundraising", 3.0),
    (r"pitch(es|ed|ing)?(?! ?decks?)", "fundraising", 1.5),
    (r"investors?", "fundraising", 2.0),
    (r"general partner|managing partner|limited partners?", "fundraising", 2.5),
    (r"(new|first|second) fund|fund (i|ii|iii|iv)", "fundraising", 2.5),
    (r"dilution", "fundraising", 2.0),
    # investing
    (r"invest(ing|ment|ments)?", "investing", 2.0),
    (r"stock market|stocks", "investing", 2.0),
    (r"index funds?|etfs?", "investing", 2.5),
    (r"dividends?", "investing", 2.0),
    (r"compound(ing)? interest", "investing", 2.0),
    (r"portfolios?", "investing", 1.5),
    (r"hedge funds?|private equity", "investing", 2.5),
    (r"asset management|wealth management", "investing", 2.0),
    (r"personal finance|financial freedom", "investing", 2.0),
    (r"reits?|real estate investing", "investing", 2.0),
    (r"market cap|earnings", "investing", 1.5),
    # building a company
    (r"saas", "building", 2.5),
    (r"b2b", "building", 2.0),
    (r"go-to-market|gtm", "building", 2.5),
    (r"business models?", "building", 2.5),
    (r"unit economics", "building", 3.0),
    (r"arr|mrr", "building", 2.5),
    (r"runway|burn rate", "building", 2.0),
    (r"how i built|built my business|small business", "building", 2.0),
    (r"revenue", "building", 1.5),
    (r"side hustle", "building", 1.5),
    (r"ceo|cto", "building", 1.5),
)
_COMPILED = tuple(
    (re.compile(rf"(?<![\w-])#?(?:{pattern})(?![\w-])", re.IGNORECASE), topic, weight)
    for pattern, topic, weight in _LEXICON
)

# Never shown (App Store Guideline 1.2: no objectionable content).
_UNSAFE = re.compile(
    r"(?<![\w-])#?(nsfw|porn\w*|onlyfans|nudes?|xxx|sex(y|ual)?|18\+|casino|sports ?betting)"
    r"(?![\w-])",
    re.IGNORECASE,
)
# Appeals and charity: "fundraising" there is not about startups.
_CHARITY = re.compile(
    r"(?<![\w-])#?(donat(e|es|ed|ion|ions)|gofundme|charity|please help|help us|gaza|"
    r"humanitarian|relief fund|prayers?|cdi|recrutons|recherchons)(?![\w-])",
    re.IGNORECASE,
)
# Shown only when nothing better is left.
_SPAMMY = re.compile(
    r"(?<![\w-])#?(airdrops?|giveaways?|meme ?coins?|presale|whitelist|free mint|pump|100x|"
    r"to the moon|dm me|link in bio)(?![\w-])",
    re.IGNORECASE,
)

# Two topic words, or one strong word in the title ("startup" alone in a caption is not
# enough: it is often a passing mention).
MIN_FIT = 0.62
# A short's caption is about its video near the start; long captions (daily round-ups,
# newsletters) mention many topics further down that the video is not about.
_LEAD_CHARS = 280
_TAIL_WEIGHT = 0.4
_GREETING = re.compile(r"^\W*(gm|gn|good morning)\b", re.IGNORECASE)
_FIT_SCALE = 4.0
_TITLE_BOOST = 1.5

_WORD = re.compile(r"[a-z][a-z0-9'-]{3,}")
_STOPWORDS = frozenset(
    "this that with from your their about into have will what when where which while there "
    "they them then than also just like more most some such only over very make made using "
    "used each other being been were does doing done would could should every across after "
    "before between through idea ideas app apps platform people users user help helps based "
    "simple easy better world new".split()
)
# Too common in startup talk to say a short is close to one particular idea.
_GENERIC = frozenset(
    "business businesses owners owner small company companies product products market markets "
    "startup startups founder founders customer customers data team teams build building tool "
    "tools software online service services global digital future growth money world "
    "manage management platform solution solutions powered first".split()
)


def classify(title: str, text: str) -> dict[str, Any]:
    """How much a short is about startups and investing.

    Returns ``fit`` (0-1), the main ``topic``, the matched ``terms``, and flags for unsafe
    or spammy wording.
    """
    by_topic: dict[str, float] = {}
    terms: list[str] = []
    body = text or ""
    for source, boost in (
        (title or "", _TITLE_BOOST),
        (body[:_LEAD_CHARS], 1.0),
        (body[_LEAD_CHARS:], _TAIL_WEIGHT),
    ):
        for pattern, topic, weight in _COMPILED:
            match = pattern.search(source)
            if not match:
                continue
            term = match.group(0).lstrip("#").lower()
            if term in terms:
                continue
            terms.append(term)
            by_topic[topic] = by_topic.get(topic, 0.0) + weight * boost
    blob = f"{title}\n{text}"
    if _CHARITY.search(blob):
        by_topic.pop("fundraising", None)
    raw = sum(by_topic.values())
    return {
        "fit": round(1 - math.exp(-raw / _FIT_SCALE), 4),
        "topic": max(by_topic, key=lambda t: by_topic[t]) if by_topic else "",
        "terms": terms[:12],
        "unsafe": bool(_UNSAFE.search(blob)),
        "spammy": bool(_SPAMMY.search(blob) or _GREETING.match(title or body)),
    }


def words(text: str) -> set[str]:
    return {w for w in _WORD.findall((text or "").lower()) if w not in _STOPWORDS}


# -- the viewer ----------------------------------------------------------------------------


def interests_from_ideas(ideas: list[dict[str, Any]]) -> dict[str, Any]:
    """What a person is building, from their own ideas: topics, words, and which idea each
    word came from (to say "close to your idea X")."""
    topics: Counter[str] = Counter()
    word_counts: Counter[str] = Counter()
    word_idea: dict[str, str] = {}
    for idea in ideas[:25]:
        title = str(idea.get("title") or "").strip()
        tags = idea.get("tags") or []
        tag_text = " ".join(str(t) for t in tags) if isinstance(tags, list) else str(tags)
        body = f"{title} {idea.get('summary') or ''} {tag_text}"
        found = classify(title, body)
        if found["topic"]:
            topics[found["topic"]] += 1
        for word in words(body) - _GENERIC:
            word_counts[word] += 1
            word_idea.setdefault(word, title)
    top = [w for w, _ in word_counts.most_common(60)]
    return {
        "topics": [t for t, _ in topics.most_common()],
        "words": top,
        "word_idea": {w: word_idea[w] for w in top if word_idea.get(w)},
    }


# -- scoring -------------------------------------------------------------------------------


def _age_days(created_at: Any, now: datetime) -> float:
    if isinstance(created_at, datetime):
        moment = created_at
    else:
        try:
            moment = datetime.fromisoformat(str(created_at).replace("Z", "+00:00"))
        except (TypeError, ValueError):
            return 365.0
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=UTC)
    return max(0.0, (now - moment).total_seconds() / 86400)


def _jitter(viewer_id: str, clip_id: str, day: str) -> float:
    digest = hashlib.sha256(f"{viewer_id}|{clip_id}|{day}".encode()).digest()
    return 0.92 + 0.16 * (digest[0] / 255)


def score(
    clip: dict[str, Any],
    interests: dict[str, Any],
    *,
    viewer_id: str = "",
    now: datetime | None = None,
) -> tuple[float, str]:
    """A short's score for this viewer, and the reason shown with it."""
    now = now or datetime.now(UTC)
    fit = float(clip.get("fit") or 0)
    relevance = 0.1 + 0.9 * fit**3  # a clearly on-topic short beats a fresh, loosely related one
    freshness = 0.35 + 0.65 * 0.5 ** (_age_days(clip.get("created_at"), now) / 60)
    reactions = (
        int(clip.get("like_count") or 0)
        + 2 * int(clip.get("reshare_count") or 0)
        + 1.5 * int(clip.get("comment_count") or 0)
    )
    engagement = min(1.6, 1 + 0.12 * math.log1p(reactions))
    text = f"{clip.get('title') or ''} {clip.get('text') or ''}"
    quality = (1.0 if clip.get("poster_url") else 0.85) * (1.0 if len(text.strip()) >= 40 else 0.8)
    if clip.get("spammy"):
        quality *= 0.3

    personal = 1.0
    close_to = ""
    shared = [w for w in interests.get("words", []) if w in words(text)]
    if shared:
        personal += min(0.8, 0.25 * len(shared))
        close_to = interests.get("word_idea", {}).get(shared[0], "")
    if clip.get("topic") and clip.get("topic") in interests.get("topics", [])[:2]:
        personal *= 1.1

    prior = {"manifest": 1.6, clips.OPEN_MEDIA_NETWORK: 1.15}.get(str(clip.get("network")), 1.0)
    jitter = _jitter(viewer_id, str(clip.get("id")), now.date().isoformat())
    total = relevance * freshness * engagement * quality * personal * prior * jitter

    label = TOPIC_LABELS.get(str(clip.get("topic") or ""), "Startups")
    reason = f"{label} · close to your idea “{close_to}”" if close_to else label
    return total, reason


def _variety_score(
    item: dict[str, Any], recent_authors: set[Any], last_networks: list[Any], last_topic: Any
) -> float:
    value = float(item.get("score") or 0)
    if item.get("author_key") in recent_authors:
        value *= 0.4
    if len(last_networks) == 2 and all(n == item.get("network") for n in last_networks):
        value *= 0.85
    if last_topic and item.get("topic") == last_topic:
        value *= 0.92
    return value


def diversify(ranked: list[dict[str, Any]], limit: int) -> list[dict[str, Any]]:
    """Greedy re-rank: no author twice within three shorts, no long runs from one network,
    alternate topics. ``ranked`` items carry ``score``; the best remaining is picked after
    penalties."""
    remaining = list(ranked)
    picked: list[dict[str, Any]] = []
    while remaining and len(picked) < limit:
        recent_authors = {p.get("author_key") for p in picked[-3:]}
        last_networks = [p.get("network") for p in picked[-2:]]
        last_topic = picked[-1].get("topic") if picked else None

        best = max(
            remaining,
            key=lambda item: _variety_score(item, recent_authors, last_networks, last_topic),
        )
        remaining.remove(best)
        picked.append(best)
    return picked


def rank(
    candidates: list[dict[str, Any]],
    interests: dict[str, Any],
    *,
    viewer_id: str = "",
    limit: int = 20,
    blocked: frozenset[str] = frozenset(),
    now: datetime | None = None,
) -> list[dict[str, Any]]:
    """Score, filter and order candidates for one viewer (each gets ``score`` and ``reason``)."""
    scored = []
    for clip in candidates:
        if clip.get("unsafe") or clip.get("author_key") in blocked:
            continue
        if float(clip.get("fit") or 0) < MIN_FIT:
            continue
        value, reason = score(clip, interests, viewer_id=viewer_id, now=now)
        scored.append({**clip, "score": value, "reason": reason})
    scored.sort(key=lambda c: c["score"], reverse=True)
    return diversify(scored, limit)


# -- the candidate pool --------------------------------------------------------------------

SEARCHES = (
    "videos about startups",
    "videos about founders",
    "videos about venture capital",
    "videos about fundraising",
    "videos about investing",
    "videos about entrepreneurship",
    "videos about stock market",
    "videos about saas",
    "videos about pitch deck",
    "videos about angel investors",
)
POOL_KEY = "pitch_shorts:pool:v1"
POOL_FRESH_SECONDS = 20 * 60
POOL_KEEP_SECONDS = 24 * 60 * 60
POOL_MAX = 400
_COLD_WAIT_SECONDS = 30.0

_refresh_lock = threading.Lock()
_refresh_done = threading.Event()
_refresh_done.set()


def author_key(clip: dict[str, Any]) -> str:
    """Opaque, stable id for an outside author (used for block lists and variety)."""
    author = clip.get("author") or {}
    who = author.get("handle") or author.get("id") or author.get("name") or "unknown"
    return f"om:{clip.get('network') or 'open-media'}:{who}"


def _prepare(clip: dict[str, Any]) -> dict[str, Any] | None:
    found = classify(str(clip.get("title") or ""), str(clip.get("text") or ""))
    if found["unsafe"] or found["fit"] < MIN_FIT:
        return None
    return {**clip, **found, "author_key": author_key(clip)}


def build_pool() -> list[dict[str, Any]]:
    """Run every search in parallel and keep the shorts that are on topic."""
    merged: dict[str, dict[str, Any]] = {}

    def run(query: str) -> list[dict[str, Any]]:
        try:
            return clips.search_videos(query)
        except OpenMediaError as exc:
            logger.warning(
                "[pitch_shorts] search failed",
                extra={"open_media.query": query, "error.type": exc.code or str(exc.status)},
            )
        except Exception:  # a network's odd payload must not empty the whole pool
            logger.warning("[pitch_shorts] search crashed", exc_info=True)
        return []

    with ThreadPoolExecutor(max_workers=len(SEARCHES)) as pool:
        for found in pool.map(run, SEARCHES):
            for clip in found:
                prepared = _prepare(clip)
                if prepared and prepared["id"] not in merged:
                    merged[prepared["id"]] = prepared
    kept = sorted(merged.values(), key=lambda c: c["fit"], reverse=True)[:POOL_MAX]
    logger.info("[pitch_shorts] pool built", extra={"pitch_shorts.pool_size": len(kept)})
    return kept


def refresh_pool() -> list[dict[str, Any]]:
    """Rebuild and store the pool; keeps the old one if every search failed."""
    if not _refresh_lock.acquire(blocking=False):
        _refresh_done.wait(_COLD_WAIT_SECONDS)
        cached = cache_get(POOL_KEY)
        return list(cached.get("clips") or []) if isinstance(cached, dict) else []
    _refresh_done.clear()
    try:
        fresh = build_pool()
        if fresh:
            cache_set(POOL_KEY, {"at": time.time(), "clips": fresh}, POOL_KEEP_SECONDS)
            return fresh
        cached = cache_get(POOL_KEY)
        return list(cached.get("clips") or []) if isinstance(cached, dict) else []
    finally:
        _refresh_done.set()
        _refresh_lock.release()


def refresh_in_background() -> None:
    if _refresh_lock.locked():
        return
    threading.Thread(target=refresh_pool, name="pitch-shorts-pool", daemon=True).start()


def candidate_pool() -> list[dict[str, Any]]:
    """The shared pool: fresh from cache, stale while a refresh runs, or built now if empty."""
    cached = cache_get(POOL_KEY)
    if isinstance(cached, dict) and isinstance(cached.get("clips"), list):
        if time.time() - float(cached.get("at") or 0) > POOL_FRESH_SECONDS:
            refresh_in_background()
        return cached["clips"]
    return refresh_pool()
