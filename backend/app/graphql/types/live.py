"""GraphQL types for live updates (``Subscription.liveUpdates``, docs/REALTIME.md)."""

from typing import Any

import strawberry


@strawberry.type
class LiveUpdate:
    """Something this person can see changed: refetch what shows it. Ids only, never content.

    ``kind``: ``ready`` (subscribed; refetch once to catch up), ``messages``, ``goals``,
    ``documents``, ``generation`` or ``pitchReels``.
    """

    kind: str
    idea_id: str | None = None
    goal_id: str | None = None
    job_id: str | None = None
    conversation_id: str | None = None
    reel_id: str | None = None


def map_live_update(event: dict[str, Any]) -> LiveUpdate:
    return LiveUpdate(
        kind=str(event.get("kind") or ""),
        idea_id=event.get("idea_id"),
        goal_id=event.get("goal_id"),
        job_id=event.get("job_id"),
        conversation_id=event.get("conversation_id"),
        reel_id=event.get("reel_id"),
    )
