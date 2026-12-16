"""Votes go only on ideas you can see: published ones, or ones shared with you."""

import pytest
from app.services.social.graph import create_social_graph_service

from tests.test_investment_service import FakeDb


@pytest.mark.asyncio
async def test_cannot_vote_on_a_private_idea_you_cannot_see():
    service = create_social_graph_service(FakeDb())
    with pytest.raises(PermissionError):
        await service.upvote_idea("priv", "mallory")
    with pytest.raises(PermissionError):
        await service.upvote_idea("missing", "mallory")


@pytest.mark.asyncio
async def test_can_vote_on_published_or_shared_ideas():
    db = FakeDb()
    db.tables["idea_collaborators"].append(
        {"idea_id": "priv", "user_id": "alice", "role": "viewer", "status": "accepted"}
    )
    service = create_social_graph_service(db)
    assert service._can_vote_on("pub", "mallory")
    assert service._can_vote_on("priv", "alice")
    assert service._can_vote_on("priv", "owner")
