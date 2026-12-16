from unittest.mock import MagicMock, patch

import pytest

from app.graphql.schema import Mutation


def _info_with_response():
    info = MagicMock()
    info.context = {
        "response": MagicMock(),
        "db": MagicMock(),
        "request": MagicMock(),
    }
    info.context["request"].client = MagicMock()
    info.context["request"].client.host = "127.0.0.1"
    return info


@pytest.mark.asyncio
async def test_start_guest_session_disabled_in_demo_mode():
    mutation = Mutation()
    info = _info_with_response()
    with patch("app.graphql.resolvers.account.DEMO_MODE", True):
        with pytest.raises(Exception, match="not available in demo mode"):
            await mutation.start_guest_session(info)


@pytest.mark.asyncio
async def test_toggle_publish_rejects_guest_account():
    mutation = Mutation()
    info = MagicMock()
    info.context = {"db": MagicMock(), "request": MagicMock()}
    with patch(
        "app.graphql.resolvers.ideas._require_full_account",
        side_effect=Exception("Create an account to use this feature."),
    ):
        with pytest.raises(Exception, match="Create an account"):
            await mutation.toggle_publish_idea(info, "00000000-0000-0000-0000-000000000001")


def _mock_db_connection_cm(cursor_side_effect=None):
    """Build a get_db_connection() context-manager mock; the cursor's
    execute() optionally raises to simulate a transient DB failure."""
    conn = MagicMock()
    cm = MagicMock()
    cm.__enter__.return_value = conn
    cm.__exit__.return_value = False
    cur = MagicMock()
    if cursor_side_effect is not None:
        cur.execute.side_effect = cursor_side_effect
    conn.cursor.return_value.__enter__.return_value = cur
    conn.cursor.return_value.__exit__.return_value = False
    return cm, cur


@pytest.mark.asyncio
async def test_start_guest_session_retries_transient_insert_failure():
    """The landing CTA must survive one transient DB failure: the resolver
    retries once with a fresh guest identity and still returns a session
    with the 30-day TTL insert."""
    mutation = Mutation()
    info = _info_with_response()

    cm_fail, cur_fail = _mock_db_connection_cm(
        cursor_side_effect=Exception("server closed the connection unexpectedly")
    )
    cm_ok, cur_ok = _mock_db_connection_cm()

    with (
        patch("app.graphql.resolvers.account.DEMO_MODE", False),
        patch("app.db.database.get_db_connection", side_effect=[cm_fail, cm_ok]),
        patch("app.auth.current_user.create_session_token", return_value="jwt-token"),
        patch("app.graphql.resolvers.account._set_browser_auth_session"),
        patch("app.graphql.resolvers.account.record_security_event"),
    ):
        result = await mutation.start_guest_session(info)

    assert result.token == "jwt-token"
    assert result.user_id
    assert result.merge_secret
    # The successful attempt ran the guest INSERT with the TTL clause intact.
    sql = cur_ok.execute.call_args[0][0]
    assert "INTERVAL '30 days'" in sql
    assert "is_guest" in sql


@pytest.mark.asyncio
async def test_start_guest_session_fails_after_both_attempts():
    """Two consecutive failures surface the generic error (no partial state)."""
    mutation = Mutation()
    info = _info_with_response()

    cm1, _ = _mock_db_connection_cm(cursor_side_effect=Exception("still down"))
    cm2, _ = _mock_db_connection_cm(cursor_side_effect=Exception("still down"))

    with (
        patch("app.graphql.resolvers.account.DEMO_MODE", False),
        patch("app.db.database.get_db_connection", side_effect=[cm1, cm2]),
        patch("app.graphql.resolvers.account._set_browser_auth_session"),
        patch("app.graphql.resolvers.account.record_security_event"),
    ):
        with pytest.raises(Exception, match="Could not start guest session"):
            await mutation.start_guest_session(info)


@pytest.mark.asyncio
async def test_guests_cannot_like_reshare_or_comment_on_pitch_reels():
    from unittest.mock import MagicMock, patch

    from app.graphql.schema import Mutation

    info = MagicMock()
    info.context = {"db": MagicMock(), "request": MagicMock()}
    with (
        patch("app.graphql.resolvers.shared.get_current_user_id", return_value="guest-1"),
        patch("app.services.identity.guest_workspace.fetch_user_is_guest", return_value=True),
    ):
        for call in (
            Mutation().toggle_pitch_reel_like(info, reel_id="r1", liked=True),
            Mutation().reshare_pitch_reel(info, reel_id="r1", reshared=True),
            Mutation().create_pitch_reel_comment(info, reel_id="r1", body="hi"),
        ):
            with pytest.raises(Exception, match="Create an account"):
                await call
