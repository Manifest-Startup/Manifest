"""``Subscription.liveUpdates``: per-person change hints over graphql-transport-ws.

Authentication happens once per socket in ``app.graphql.router`` (session cookie with an
allowed Origin, or a bearer token); it stores the person in the connection context.
"""

from collections.abc import AsyncGenerator

import strawberry
from app.graphql.types.live import LiveUpdate, map_live_update
from app.services.shared import live_updates

LIVE_USER_KEY = "live_user_id"
LIVE_OM_USER_KEY = "live_om_user_id"


@strawberry.type
class LiveSubscription:
    @strawberry.subscription
    async def live_updates(self, info: strawberry.Info) -> AsyncGenerator[LiveUpdate, None]:
        """Change hints for the signed-in person; the first event is ``ready``."""
        context = info.context if isinstance(info.context, dict) else {}
        user_id = context.get(LIVE_USER_KEY)
        if not user_id or not live_updates.enabled():
            raise PermissionError("Authentication required for Subscription.liveUpdates")
        async for event in live_updates.subscribe(str(user_id), context.get(LIVE_OM_USER_KEY)):
            yield map_live_update(event)
