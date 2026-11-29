"""The ``/graphql`` router: queries and mutations over HTTP, subscriptions over WebSocket.

Subscriptions speak ``graphql-transport-ws`` on the same path. A socket is authenticated
once, at ``connection_init``, with the rules live voice uses (``app.security.websocket_auth``):
a session cookie only from an allowed Origin, or ``Authorization: Bearer``. Anonymous or
foreign-origin sockets are closed with 4403. ``LIVE_UPDATES_ENABLED=false`` stops offering
the WebSocket protocol entirely (4406), so clients keep polling. See docs/REALTIME.md.
"""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from app.auth.current_user import get_current_user_id_optional
from app.graphql.resolvers.live import LIVE_OM_USER_KEY, LIVE_USER_KEY
from app.security.websocket_auth import cookie_origin_ok
from app.services.shared import live_updates
from starlette.concurrency import run_in_threadpool
from strawberry.exceptions import ConnectionRejectionError
from strawberry.fastapi import GraphQLRouter
from strawberry.subscriptions import GRAPHQL_TRANSPORT_WS_PROTOCOL
from strawberry.types.unset import UNSET

# Each open app needs one subscription; a few spare covers quick re-subscribes.
MAX_SUBSCRIPTIONS_PER_CONNECTION = 4


def _om_user_id(user_id: str) -> str | None:
    try:
        from app.services.integrations.open_media.identity import om_user_id_for

        return om_user_id_for(user_id)
    except Exception:  # noqa: BLE001 — Manifest-side events still flow without it
        return None


async def authenticate_socket(context: dict[str, Any]) -> str:
    """The person on this socket, stored in ``context``; raises ConnectionRejectionError."""
    websocket = context.get("request")
    if websocket is None or not cookie_origin_ok(websocket):
        raise ConnectionRejectionError({"reason": "Origin not allowed"})
    # Session checks hit the database; keep them off the event loop.
    user_id = await run_in_threadpool(get_current_user_id_optional, websocket)
    if not user_id:
        raise ConnectionRejectionError({"reason": "Sign in to get live updates"})
    context[LIVE_USER_KEY] = str(user_id)
    context[LIVE_OM_USER_KEY] = await run_in_threadpool(_om_user_id, str(user_id))
    return str(user_id)


class ManifestGraphQLRouter(GraphQLRouter):
    async def on_ws_connect(self, context: Any):  # type: ignore[override]
        await authenticate_socket(context)
        return UNSET


def build_graphql_router(schema: Any, context_getter: Any) -> GraphQLRouter:
    protocols = (GRAPHQL_TRANSPORT_WS_PROTOCOL,) if live_updates.enabled() else ()
    return ManifestGraphQLRouter(
        schema,
        context_getter=context_getter,
        subscription_protocols=protocols,
        connection_init_wait_timeout=timedelta(seconds=10),
        max_subscriptions_per_connection=MAX_SUBSCRIPTIONS_PER_CONNECTION,
    )
