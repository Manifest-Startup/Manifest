"""Live updates: graphql-transport-ws subscriptions on /graphql (docs/REALTIME.md)."""

from __future__ import annotations

import asyncio

import pytest
from app.graphql import router as live_router
from app.services.shared import live_updates
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

PROTOCOL = "graphql-transport-ws"
SUBSCRIBE = {
    "id": "1",
    "type": "subscribe",
    "payload": {"query": "subscription { liveUpdates { kind goalId ideaId conversationId } }"},
}
ORIGIN = {"origin": "http://testserver"}


@pytest.fixture(autouse=True)
def _clean(monkeypatch):
    monkeypatch.delenv("LIVE_UPDATES_ENABLED", raising=False)
    monkeypatch.setattr(live_router, "_om_user_id", lambda user_id: f"om-{user_id}")
    live_updates._reset_for_tests()
    yield
    live_updates._reset_for_tests()


@pytest.fixture
def client():
    from app.main import app

    return TestClient(app)


def _as(monkeypatch, user_id):
    monkeypatch.setattr(live_router, "get_current_user_id_optional", lambda ws: user_id)


def _connect(ws):
    ws.send_json({"type": "connection_init"})
    return ws.receive_json()


def _next(ws):
    message = ws.receive_json()
    assert message["type"] == "next", message
    return message["payload"]["data"]["liveUpdates"]


def test_anonymous_sockets_are_refused(client, monkeypatch):
    _as(monkeypatch, None)
    with pytest.raises(WebSocketDisconnect) as closed:
        with client.websocket_connect("/graphql", subprotocols=[PROTOCOL]) as ws:
            _connect(ws)
    assert closed.value.code == 4403


def test_cookie_sockets_from_foreign_origins_are_refused(client, monkeypatch):
    _as(monkeypatch, "u1")
    client.cookies.set("session_token", "tok")
    with pytest.raises(WebSocketDisconnect) as closed:
        with client.websocket_connect(
            "/graphql", subprotocols=[PROTOCOL], headers={"origin": "https://evil.example"}
        ) as ws:
            _connect(ws)
    assert closed.value.code == 4403


def test_subscriptions_without_a_socket_identity_are_refused_by_the_schema():
    from app.graphql.schema import schema

    async def run():
        result = await schema.subscribe(SUBSCRIBE["payload"]["query"], context_value={})
        if hasattr(result, "__aiter__"):
            async for item in result:
                return item
        return result

    outcome = asyncio.run(run())
    assert outcome.errors and "Authentication required" in outcome.errors[0].message


@pytest.mark.parametrize("accept", ["application/json", "multipart/mixed;subscriptionSpec=1.0"])
def test_subscriptions_over_http_are_refused_even_when_signed_in(client, monkeypatch, accept):
    import app.auth.current_user as current_user

    monkeypatch.setattr(current_user, "get_current_user_id_optional", lambda request: "u1")
    response = client.post(
        "/graphql",
        json={"query": SUBSCRIBE["payload"]["query"]},
        headers={"accept": accept, **ORIGIN},
    )
    assert "Authentication required for Subscription.liveUpdates" in response.text
    assert live_updates.subscriber_count() == 0


def test_an_event_reaches_only_its_person(client, monkeypatch):
    _as(monkeypatch, "u1")
    client.cookies.set("session_token", "tok")
    with client.websocket_connect("/graphql", subprotocols=[PROTOCOL], headers=ORIGIN) as ws:
        assert _connect(ws)["type"] == "connection_ack"
        ws.send_json(SUBSCRIBE)
        assert _next(ws)["kind"] == "ready"
        live_updates.publish("goals", user_ids=["someone-else"], goal_id="g-other")
        live_updates.publish("goals", user_ids=["u1"], goal_id="g1")
        update = _next(ws)
        assert update == {"kind": "goals", "goalId": "g1", "ideaId": None, "conversationId": None}
        # Open Media webhooks address people by their Open Media id.
        live_updates.publish("messages", om_user_ids=["om-u1"], conversation_id="c1")
        assert _next(ws)["conversationId"] == "c1"
    assert live_updates.subscriber_count() == 0


def test_bearer_tokens_need_no_origin(client, monkeypatch):
    _as(monkeypatch, "u2")
    with client.websocket_connect(
        "/graphql", subprotocols=[PROTOCOL], headers={"authorization": "Bearer tok"}
    ) as ws:
        assert _connect(ws)["type"] == "connection_ack"


def test_the_kill_switch_stops_offering_the_protocol(monkeypatch):
    monkeypatch.setenv("LIVE_UPDATES_ENABLED", "false")
    from app.graphql.schema import schema
    from fastapi import FastAPI

    app = FastAPI()
    app.include_router(live_router.build_graphql_router(schema, lambda: {}), prefix="/graphql")
    with pytest.raises(WebSocketDisconnect) as closed:
        with TestClient(app).websocket_connect("/graphql", subprotocols=[PROTOCOL]) as ws:
            ws.receive_json()
    assert closed.value.code == 4406
    # Publishing is a no-op while disabled.
    live_updates.publish("goals", user_ids=["u1"])


def test_publish_never_raises_and_drops_when_a_queue_is_full():
    async def run():
        stream = live_updates.subscribe("u3")
        assert (await stream.__anext__())["kind"] == "ready"
        for _ in range(live_updates.QUEUE_SIZE + 5):
            live_updates.publish("documents", user_ids=["u3"], idea_id="i1")
        await asyncio.sleep(0)
        first = await stream.__anext__()
        await stream.aclose()
        return first

    assert asyncio.run(run()) == {"kind": "documents", "idea_id": "i1"}
    assert live_updates.subscriber_count() == 0


def test_too_many_subscriptions_for_one_person_are_refused(monkeypatch):
    monkeypatch.setattr(live_updates, "MAX_PER_USER", 1)

    async def run():
        first = live_updates.subscribe("u4")
        await first.__anext__()
        second = live_updates.subscribe("u4")
        with pytest.raises(live_updates.TooManySubscriptions):
            await second.__anext__()
        await first.aclose()

    asyncio.run(run())


def test_goal_events_publish_a_hint(monkeypatch):
    from app.services.goals import store

    seen = []
    monkeypatch.setattr(store.live_updates, "publish", lambda kind, **kw: seen.append((kind, kw)))
    monkeypatch.setattr(store, "insert", lambda db, table, row: {"id": "e1", **row})
    store.record_event(object(), "u1", "g1", "task.completed", "Done")
    assert seen == [("goals", {"user_ids": ["u1"], "goal_id": "g1"})]
