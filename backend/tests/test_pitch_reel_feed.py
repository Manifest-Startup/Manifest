"""Pitch Shorts feed: founders' pitch clips and Open Media shorts, ranked (ADR 0028)."""

import pytest
from app.db.database import InMemoryDatabaseClient
from app.services.integrations.open_media.client import OpenMediaUnavailable
from app.services.integrations.open_media.clips import normalize_network_clip
from app.services.pitch_reels import recommend
from app.services.pitch_reels import service as reel_service
from app.services.pitch_reels.service import DEMO_REEL_IDS, PitchReelService
from app.services.shared.cache import _reset_for_tests


@pytest.fixture(autouse=True)
def no_outside_pool(monkeypatch):
    """Tests never search Open Media; a test that wants outside shorts sets its own pool."""
    _reset_for_tests()
    monkeypatch.setattr(recommend, "candidate_pool", lambda: [])


def _network_short(clip_id, text, *, network="lens", handle="ana", post_id=None):
    raw = {
        "id": clip_id,
        "network": network,
        "title": None,
        "text": text,
        "createdAt": "2026-12-01T00:00:00Z",
        "url": f"https://example.org/{clip_id}",
        "author": {"name": handle.title(), "handle": handle, "avatarUrl": None},
        "media": [{"type": "video", "url": f"https://cdn.example.org/{clip_id}.mp4"}],
        "engagement": {"likes": 4, "reposts": 1, "replies": 0},
    }
    clip = normalize_network_clip(raw)
    assert clip
    if post_id:
        clip["post_id"] = post_id
    return recommend._prepare(clip)


def _reel(reel_id, *, post=None, published=True, created="2026-11-01", **extra):
    return {
        "reel_id": reel_id,
        "idea_id": f"idea-{reel_id}",
        "creator_user_id": "founder",
        "title": f"Title {reel_id}",
        "description": "<p>Long note content.</p>" * 200,
        "om_post_id": post,
        "video_status": "ready" if post else "pending",
        "is_published": published,
        "created_at": created,
        **extra,
    }


def _clip(post_id, **extra):
    return {
        "id": post_id,
        "video_url": f"https://cdn.openmedia.site/{post_id}.mp4",
        "poster_url": None,
        "author": {
            "id": "om-founder",
            "handle": "founder",
            "display_name": "F",
            "avatar_url": None,
        },
        "like_count": 3,
        "comment_count": 2,
        "reshare_count": 1,
        "viewer_liked": True,
        "viewer_reshared": False,
        **extra,
    }


@pytest.fixture
def db():
    store = InMemoryDatabaseClient()
    store.table("users").insert(
        {"user_id": "founder", "username": "founder", "first_name": "Ada"}
    ).execute()
    return store


@pytest.mark.asyncio
async def test_feed_shows_founder_clips_and_only_your_own_waiting_reel(db, monkeypatch):
    for row in (
        _reel("a", post="p-a", created="2026-11-03"),
        _reel("b", post="p-b", created="2026-11-02"),
        _reel("waiting", created="2026-11-04"),
        _reel("draft", post="p-draft", published=False),
        _reel(DEMO_REEL_IDS[0], post="p-demo"),
    ):
        db.table("pitch_reels").insert(row).execute()
    seen = {}

    def fake_feed(viewer):
        seen["viewer"] = viewer
        return [_clip("p-b"), _clip("p-unknown"), _clip("p-a", viewer_liked=False), _clip("p-demo")]

    monkeypatch.setattr(reel_service.clips, "feed", fake_feed)
    feed = await PitchReelService(db).list_feed("viewer", limit=10)

    assert seen["viewer"] == "viewer"
    assert {row["reel_id"] for row in feed} == {"a", "b"}  # someone else's waiting reel: hidden
    by_id = {row["reel_id"]: row for row in feed}
    first = by_id["b"]
    assert first["video_url"] == "https://cdn.openmedia.site/p-b.mp4"
    assert first["stats"] == {"like_count": 3, "comment_count": 2, "share_count": 1}
    assert first["viewer_state"] == {"liked": True, "reshared": False}
    assert first["creator"]["handle"] == "founder"
    assert first["source"] == "manifest" and first["can_react"] is True
    assert first["reason"] == "Founder pitch"
    assert by_id["a"]["viewer_state"]["liked"] is False
    assert len(first["description"]) <= 641 and "<p>" not in first["description"]

    mine = await PitchReelService(db).list_feed("founder", limit=10)
    assert mine[0]["reel_id"] == "waiting"
    assert mine[0]["video_url"] == "" and mine[0]["video_status"] == "pending"


@pytest.mark.asyncio
async def test_feed_blends_open_media_shorts_about_startups(db, monkeypatch):
    db.table("pitch_reels").insert(_reel("a", post="p-a", created="2026-12-01")).execute()
    monkeypatch.setattr(reel_service.clips, "feed", lambda v: [_clip("p-a")])
    pool = [
        _network_short("lens:1", "Our seed round: what founders should know about term sheets"),
        _network_short(
            "farcaster:2",
            "VCs and angel investors on fundraising",
            network="farcaster",
            handle="bo",
        ),
        _network_short(
            "open-media:3",
            "Startup founders on product-market fit",
            network="open-media",
            handle="cy",
            post_id="3",
        ),
        _network_short("lens:4", "Blocked founder talks venture capital", handle="blocked"),
    ]
    monkeypatch.setattr(recommend, "candidate_pool", lambda: pool)
    feed = await PitchReelService(db).list_feed(
        "viewer", limit=10, blocked=frozenset({"om:lens:blocked"})
    )
    ids = [row["reel_id"] for row in feed]
    assert ids[0] == "a"  # a founder's pitch outranks outside shorts of the same age
    assert set(ids) == {"a", "om:lens:1", "om:farcaster:2", "om:open-media:3"}
    lens = next(row for row in feed if row["reel_id"] == "om:lens:1")
    assert lens["source"] == "lens" and lens["source_url"] == "https://example.org/lens:1"
    assert lens["can_react"] is False and lens["idea_id"] is None
    assert lens["creator"]["role"] == "Lens" and lens["creator"]["user_id"] == "om:lens:ana"
    assert lens["reason"] == "Fundraising"
    native = next(row for row in feed if row["reel_id"] == "om:open-media:3")
    assert native["can_react"] is True


@pytest.mark.asyncio
async def test_feed_says_when_a_short_is_close_to_your_idea(db, monkeypatch):
    db.table("ideas").insert(
        {"idea_id": "i1", "user_id": "viewer", "title": "Ledgerly", "summary": "bookkeeping"}
    ).execute()
    pool = [
        _network_short("lens:1", "Raising a seed round with term sheets for bookkeeping software")
    ]
    monkeypatch.setattr(recommend, "candidate_pool", lambda: pool)
    feed = await PitchReelService(db).list_feed("viewer")
    assert feed[0]["reason"] == "Fundraising · close to your idea “Ledgerly”"


@pytest.mark.asyncio
async def test_reactions_work_only_on_open_media_posts(db, monkeypatch):
    calls = []
    monkeypatch.setattr(
        reel_service.clips,
        "set_like",
        lambda uid, pid, liked: calls.append(pid) or {"like_count": 1},
    )
    svc = PitchReelService(db)
    await svc.set_like("om:open-media:3", "viewer", True)
    assert calls == ["3"]
    with pytest.raises(ValueError, match="where it was posted"):
        await svc.set_like("om:lens:1", "viewer", True)
    assert await svc.list_comments("om:lens:1", "viewer") == []


@pytest.mark.asyncio
async def test_feed_survives_an_open_media_outage(db, monkeypatch):
    db.table("pitch_reels").insert(_reel("a", post="p-a")).execute()

    def down(viewer):
        raise OpenMediaUnavailable("down", status=503)

    monkeypatch.setattr(reel_service.clips, "feed", down)
    feed = await PitchReelService(db).list_feed("viewer")
    assert [row["reel_id"] for row in feed] == []  # clip-backed reels need Open Media


@pytest.mark.asyncio
async def test_feed_respects_limit(db, monkeypatch):
    for idx in range(5):
        db.table("pitch_reels").insert(_reel(f"r{idx}", post=f"p{idx}")).execute()
    monkeypatch.setattr(reel_service.clips, "feed", lambda v: [_clip(f"p{i}") for i in range(5)])
    feed = await PitchReelService(db).list_feed("viewer", limit=2)
    assert len(feed) == 2 and {row["reel_id"] for row in feed} <= {f"r{i}" for i in range(5)}


@pytest.mark.asyncio
async def test_empty_feed_does_not_call_open_media(db, monkeypatch):
    def boom(viewer):
        raise AssertionError("no reels, no Open Media call")

    monkeypatch.setattr(reel_service.clips, "feed", boom)
    assert await PitchReelService(db).list_feed("viewer") == []


@pytest.mark.asyncio
async def test_like_requires_a_posted_clip(db, monkeypatch):
    db.table("pitch_reels").insert(_reel("waiting")).execute()
    db.table("pitch_reels").insert(_reel("a", post="p-a")).execute()
    calls = []
    monkeypatch.setattr(
        reel_service.clips,
        "set_like",
        lambda uid, pid, liked: calls.append((uid, pid, liked)) or {"like_count": 4},
    )
    svc = PitchReelService(db)
    with pytest.raises(ValueError, match="not ready"):
        await svc.set_like("waiting", "viewer", True)
    result = await svc.set_like("a", "viewer", True)
    assert calls == [("viewer", "p-a", True)]
    assert result == {"reel_id": "a", "liked": True, "like_count": 4}


@pytest.mark.asyncio
async def test_feed_inputs_are_fetched_concurrently(monkeypatch):
    """Reels (+ clips), the outside pool and the viewer's interests overlap in time."""
    import time

    def slow(value):
        def run(*_a, **_k):
            time.sleep(0.15)
            return value

        return run

    service = PitchReelService(InMemoryDatabaseClient())
    monkeypatch.setattr(service, "_published_reels", slow([]))
    monkeypatch.setattr(service, "_viewer_interests", slow({}))
    monkeypatch.setattr(recommend, "candidate_pool", slow([]))
    started = time.perf_counter()
    assert await service.list_feed("viewer") == []
    assert time.perf_counter() - started < 0.4  # sequential would take 0.45 s
