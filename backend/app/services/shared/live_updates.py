"""Live updates: tiny per-user pub/sub behind the ``liveUpdates`` GraphQL subscription.

Services call :func:`publish` where data changes (a goal step moved, documents were saved,
a pitch reel finished, a message arrived). Each event is a hint (kind plus ids, never
content); the client refetches what it shows. See docs/REALTIME.md.

Delivery is in-process by default, which is all a single web worker needs
(``WEB_CONCURRENCY=1`` and the in-process generation worker). When ``REDIS_URL`` is set
and reachable, events go through one Redis channel instead, so every web worker sees
them. Publishing never raises and never blocks on a slow subscriber: each subscriber has
a small bounded queue and extra events are dropped (they are hints; the next one, or the
client's slow fallback poll, catches up).

``LIVE_UPDATES_ENABLED=false`` turns the whole path off (the server stops offering the
WebSocket protocol, so clients stay on polling).
"""

from __future__ import annotations

import asyncio
import json
import os
import threading
from collections.abc import AsyncIterator, Iterable
from typing import Any

from app.utils.logger import logger

CHANNEL = "manifest:live-updates"
QUEUE_SIZE = 32
MAX_PER_USER = 8
MAX_TOTAL = 500

KINDS = ("ready", "messages", "goals", "documents", "generation", "pitchReels")
_ID_FIELDS = ("idea_id", "goal_id", "job_id", "conversation_id", "reel_id")

_lock = threading.Lock()
# topic ("u:<user id>" or "om:<Open Media user id>") -> {queue: loop}
_subscribers: dict[str, dict[asyncio.Queue, asyncio.AbstractEventLoop]] = {}
_listener: threading.Thread | None = None


class TooManySubscriptions(RuntimeError):
    pass


def enabled() -> bool:
    raw = (os.getenv("LIVE_UPDATES_ENABLED") or "").strip().lower()
    return raw not in {"0", "false", "no", "off"}


def _topics(user_ids: Iterable[Any], om_user_ids: Iterable[Any]) -> list[str]:
    topics = {f"u:{u}" for u in user_ids if u}
    topics.update(f"om:{o}" for o in om_user_ids if o)
    return sorted(topics)


def _deliver(topics: list[str], event: dict[str, Any]) -> None:
    """Hand ``event`` to every local subscriber of ``topics`` (any thread)."""
    with _lock:
        targets: dict[asyncio.Queue, asyncio.AbstractEventLoop] = {}
        for topic in topics:
            targets.update(_subscribers.get(topic, {}))
    for queue, loop in targets.items():
        try:
            loop.call_soon_threadsafe(_offer, queue, event)
        except RuntimeError:  # the subscriber's loop has closed
            continue


def _offer(queue: asyncio.Queue, event: dict[str, Any]) -> None:
    try:
        queue.put_nowait(event)
    except asyncio.QueueFull:
        pass  # a slow subscriber skips hints; it refetches on the next one


def _redis() -> Any:
    from app.services.shared.cache import _get_redis

    return _get_redis()


def publish(
    kind: str,
    *,
    user_ids: Iterable[Any] = (),
    om_user_ids: Iterable[Any] = (),
    **ids: Any,
) -> None:
    """Tell these people's open apps that ``kind`` changed. Never raises."""
    try:
        if not enabled():
            return
        topics = _topics(user_ids, om_user_ids)
        if not topics:
            return
        event = {"kind": kind, **{k: str(ids[k]) for k in _ID_FIELDS if ids.get(k)}}
        client = _redis()
        if client is not None:
            try:
                client.publish(CHANNEL, json.dumps({"topics": topics, "event": event}))
                return
            except Exception as exc:  # noqa: BLE001 — fall back to this process only
                logger.debug("[live] redis publish failed (%s); delivering locally", exc)
        _deliver(topics, event)
    except Exception as exc:  # noqa: BLE001 — a live hint must never break a write
        logger.warning("[live] publish failed", extra={"exception.type": type(exc).__name__})


def _listen_forever(url: str) -> None:  # pragma: no cover - needs a Redis server
    import redis

    while True:
        try:
            client = redis.Redis.from_url(url, socket_timeout=30, decode_responses=True)
            pubsub = client.pubsub(ignore_subscribe_messages=True)
            pubsub.subscribe(CHANNEL)
            while True:
                message = pubsub.get_message(timeout=20)
                if not message:
                    continue
                data = json.loads(message.get("data") or "{}")
                _deliver(list(data.get("topics") or []), dict(data.get("event") or {}))
        except Exception as exc:  # noqa: BLE001
            logger.warning("[live] redis listener restarting (%s)", type(exc).__name__)
            threading.Event().wait(5)


def _ensure_listener() -> None:
    """With Redis, one daemon thread per process fans the shared channel out locally."""
    global _listener
    if _listener is not None or _redis() is None:
        return
    with _lock:
        if _listener is not None:
            return
        _listener = threading.Thread(
            target=_listen_forever,
            args=(os.getenv("REDIS_URL", "").strip(),),
            name="live-updates-redis",
            daemon=True,
        )
        _listener.start()


def subscriber_count() -> int:
    with _lock:
        return len({q for subs in _subscribers.values() for q in subs})


async def subscribe(user_id: str, om_user_id: str | None = None) -> AsyncIterator[dict[str, Any]]:
    """Yield ``{"kind": "ready"}`` once, then this person's events until the caller stops."""
    topics = _topics([user_id], [om_user_id] if om_user_id else [])
    queue: asyncio.Queue = asyncio.Queue(maxsize=QUEUE_SIZE)
    loop = asyncio.get_running_loop()
    with _lock:
        mine = len(_subscribers.get(f"u:{user_id}", {}))
        total = len({q for subs in _subscribers.values() for q in subs})
        if mine >= MAX_PER_USER or total >= MAX_TOTAL:
            raise TooManySubscriptions("Too many live connections; the app will poll instead.")
        for topic in topics:
            _subscribers.setdefault(topic, {})[queue] = loop
    _ensure_listener()
    try:
        yield {"kind": "ready"}
        while True:
            yield await queue.get()
    finally:
        with _lock:
            for topic in topics:
                subs = _subscribers.get(topic)
                if subs is not None:
                    subs.pop(queue, None)
                    if not subs:
                        _subscribers.pop(topic, None)


def _reset_for_tests() -> None:
    with _lock:
        _subscribers.clear()
