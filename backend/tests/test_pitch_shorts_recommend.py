"""Startup and investing shorts recommender (ADR 0028): topic filter, scoring, variety, pool."""

import time
from datetime import UTC, datetime

from app.services.integrations.open_media import clips
from app.services.integrations.open_media.client import OpenMediaUnavailable
from app.services.pitch_reels import recommend
from app.services.shared.cache import cache_get, cache_set

NOW = datetime(2026, 12, 8, tzinfo=UTC)


def _raw(clip_id, text, *, network="lens", handle="ana", created="2026-12-01T00:00:00Z", **extra):
    return {
        "id": clip_id,
        "network": network,
        "title": extra.pop("title", None),
        "text": text,
        "createdAt": created,
        "url": f"https://example.org/{clip_id}",
        "author": {"name": handle, "handle": handle},
        "media": extra.pop(
            "media", [{"type": "video", "url": f"https://cdn.example.org/{clip_id}.m3u8"}]
        ),
        "engagement": extra.pop("engagement", {"likes": 0, "reposts": 0, "replies": 0}),
        **extra,
    }


def _short(clip_id, text, **kwargs):
    return recommend._prepare(clips.normalize_network_clip(_raw(clip_id, text, **kwargs)))


# -- normalizing --------------------------------------------------------------------------


def test_only_https_video_posts_are_kept():
    assert (
        clips.normalize_network_clip(_raw("a", "x", media=[{"type": "image", "url": "https://i"}]))
        is None
    )
    assert (
        clips.normalize_network_clip(_raw("a", "x", media=[{"type": "video", "url": "http://v"}]))
        is None
    )
    clip = clips.normalize_network_clip(_raw("open-media:42", "x", network="open-media"))
    assert clip["post_id"] == "42" and clip["video_url"].startswith("https://")
    assert clips.normalize_network_clip(_raw("lens:1", "x"))["post_id"] is None


# -- topic filter -------------------------------------------------------------------------


def test_startup_and_investing_shorts_pass_the_filter():
    assert _short("1", "Founders: how we closed our seed round") is not None
    assert _short("2", "Index funds vs stocks: investing for beginners") is not None
    assert _short("3", "Pitch deck", title="Pitch deck teardown") is not None  # strong title word


def test_passing_mentions_charity_and_unsafe_posts_are_dropped():
    assert _short("1", "Join my start up society in the mountains") is None
    assert _short("2", "Please help us, fundraising for families in need, donate") is None
    assert _short("3", "#nsfw founders startup venture capital") is None
    assert recommend.classify("", "Startup founders airdrop giveaway")["spammy"] is True
    assert recommend.classify("", "GM Far! Startup founders and VCs today")["spammy"] is True
    roundup = "Morning everyone, here is what I saw today in the news. " * 6 + "startup vc"
    assert _short("4", roundup) is None  # topic words deep in a long caption


def test_classify_explains_its_topic():
    found = recommend.classify("Series A", "VCs and term sheets")
    assert found["topic"] == "fundraising"
    assert {"series a", "vcs", "term sheets"} <= set(found["terms"])


# -- scoring and variety ------------------------------------------------------------------


def test_personal_fit_and_reason_come_from_the_viewers_ideas():
    interests = recommend.interests_from_ideas(
        [{"title": "Ledgerly", "summary": "bookkeeping for freelancers", "tags": ["fintech"]}]
    )
    on = _short("1", "Bookkeeping tools raise a seed round, term sheets signed")
    off = _short("2", "Game studios raise a seed round, term sheets signed")
    score_on, reason_on = recommend.score(on, interests, now=NOW)
    score_off, reason_off = recommend.score(off, interests, now=NOW)
    assert score_on > score_off
    assert reason_on == "Fundraising · close to your idea “Ledgerly”"
    assert reason_off == "Fundraising"


def test_fresh_popular_shorts_beat_old_quiet_ones():
    text = "Startup founders on fundraising and venture capital"
    fresh = _short("1", text, engagement={"likes": 40, "reposts": 5, "replies": 3})
    old = _short("2", text, created="2023-01-01T00:00:00Z")
    empty = recommend.interests_from_ideas([])
    assert recommend.score(fresh, empty, now=NOW)[0] > recommend.score(old, empty, now=NOW)[0]


def test_rank_spreads_authors_and_skips_blocked_ones():
    text = "Startup founders on fundraising and venture capital"
    pool = [_short(f"a{i}", text, handle="ana") for i in range(4)] + [
        _short("b1", text, handle="bo"),
        _short("c1", text, handle="cy"),
        _short("x1", text, handle="blocked"),
    ]
    ranked = recommend.rank(
        pool,
        recommend.interests_from_ideas([]),
        limit=6,
        blocked=frozenset({"om:lens:blocked"}),
        now=NOW,
    )
    authors = [c["author_key"] for c in ranked]
    assert "om:lens:blocked" not in authors
    assert authors[0] != authors[1] and authors[1] != authors[2]
    assert all(c["reason"] for c in ranked)


# -- the pool -----------------------------------------------------------------------------


def test_build_pool_merges_searches_and_survives_failures(monkeypatch):
    def search(query):
        if query == "videos about investing":
            raise OpenMediaUnavailable("down", status=503)
        if query == "videos about saas":
            raise RuntimeError("odd payload")
        return [
            clips.normalize_network_clip(_raw("lens:1", "Startup founders raise a seed round")),
            clips.normalize_network_clip(_raw("lens:2", "My cat video")),
        ]

    monkeypatch.setattr(recommend.clips, "search_videos", search)
    pool = recommend.build_pool()
    assert [c["id"] for c in pool] == ["lens:1"]  # deduped, off-topic dropped
    assert pool[0]["author_key"] == "om:lens:ana" and pool[0]["fit"] >= recommend.MIN_FIT


def test_refresh_keeps_the_old_pool_when_every_search_fails(monkeypatch):
    cache_set(recommend.POOL_KEY, {"at": 1.0, "clips": [{"id": "old"}]}, 60)
    monkeypatch.setattr(recommend.clips, "search_videos", lambda q: [])
    assert recommend.refresh_pool() == [{"id": "old"}]
    assert cache_get(recommend.POOL_KEY)["clips"] == [{"id": "old"}]


def test_stale_pool_is_served_while_it_refreshes(monkeypatch):
    cache_set(recommend.POOL_KEY, {"at": time.time() - 10_000, "clips": [{"id": "stale"}]}, 60)
    started = []
    monkeypatch.setattr(recommend, "refresh_in_background", lambda: started.append(True))
    assert recommend.candidate_pool() == [{"id": "stale"}]
    assert started == [True]


def test_cold_pool_is_built_now(monkeypatch):
    monkeypatch.setattr(
        recommend.clips,
        "search_videos",
        lambda q: [clips.normalize_network_clip(_raw("lens:9", "VCs explain term sheets"))],
    )
    assert [c["id"] for c in recommend.candidate_pool()] == ["lens:9"]
    assert cache_get(recommend.POOL_KEY)["clips"][0]["id"] == "lens:9"
