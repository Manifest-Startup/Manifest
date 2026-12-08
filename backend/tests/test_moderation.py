"""Report and block (Guideline 1.2): validation, fail-safe block list and feed filtering."""

import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from app.services.social import moderation


def _db(rows=()):
    cur = MagicMock()
    cur.fetchall.return_value = list(rows)
    conn = MagicMock()
    conn.cursor.return_value.__enter__.return_value = cur
    ctx = MagicMock()
    ctx.__enter__.return_value = conn
    return ctx, cur


def test_report_rejects_unknown_kind_and_empty_target():
    with pytest.raises(ValueError):
        moderation.report_content("u1", "spam", "x")
    with pytest.raises(ValueError):
        moderation.report_content("u1", "reel", "  ")


def test_report_is_stored():
    ctx, cur = _db()
    with patch.object(moderation, "get_db_connection", return_value=ctx):
        moderation.report_content("u1", "comment", "c9", "a2", "abusive")
    sql, params = cur.execute.call_args.args
    assert "INSERT INTO content_reports" in sql
    assert params == ("u1", "comment", "c9", "a2", "abusive")


def test_cannot_block_yourself():
    with pytest.raises(ValueError):
        moderation.block("u1", "u1")


def test_block_list_never_breaks_feeds():
    with patch.object(moderation, "get_db_connection", side_effect=RuntimeError("no table")):
        assert moderation.blocked_ids("u1") == frozenset()
    assert moderation.blocked_ids(None) == frozenset()


def test_feed_hides_blocked_creators():
    from app.graphql.resolvers import pitch_reels as R

    reels = [
        SimpleNamespace(creator=SimpleNamespace(user_id="bad")),
        SimpleNamespace(creator=SimpleNamespace(user_id="ok")),
    ]
    service = MagicMock(list_feed=AsyncMock(return_value=reels))
    info = SimpleNamespace(context={"request": MagicMock(), "db": MagicMock()})
    with (
        patch.object(R, "get_current_user_id", return_value="me"),
        patch("app.services.integrations.open_media.settings.enabled", return_value=True),
        patch("app.services.pitch_reels.service.create_pitch_reel_service", return_value=service),
        patch.object(R, "map_pitch_reel", side_effect=lambda r: r),
        patch.object(R.moderation, "blocked_ids", return_value=frozenset({"bad"})),
    ):
        out = asyncio.run(R.PitchReelsQuery.pitch_reels_feed(None, info))
    assert [r.creator.user_id for r in out] == ["ok"]
