"""Stage 8 of #102: rate-limit counters on the shared cache.

With Redis (``REDIS_URL``) every worker counts in one Redis key per bucket
and window; without it the Postgres counter runs exactly as before.
"""

from __future__ import annotations

import threading
from types import SimpleNamespace

import pytest
from app.security import rate_limit_policies as rlp
from app.services.shared import cache as cs
from app.services.shared import rate_limit as rl
from fastapi import HTTPException


class _FakeRedis:
    """Redis stand-in with the INCR/EXPIRE transaction the limiter uses."""

    def __init__(self):
        self.counts: dict[str, int] = {}
        self.ttl: dict[str, int] = {}
        self.lock = threading.Lock()  # MULTI/EXEC is atomic on a real server

    def ping(self):
        return True

    def pipeline(self, transaction=True):
        assert transaction, "the counter must run in a MULTI/EXEC transaction"
        return _FakePipeline(self)


class _FakePipeline:
    def __init__(self, redis):
        self.redis = redis
        self.ops: list[tuple[str, str, int | None]] = []

    def incr(self, key):
        self.ops.append(("incr", key, None))

    def expire(self, key, seconds):
        self.ops.append(("expire", key, seconds))

    def execute(self):
        results = []
        with self.redis.lock:
            for op, key, arg in self.ops:
                if op == "incr":
                    self.redis.counts[key] = self.redis.counts.get(key, 0) + 1
                    results.append(self.redis.counts[key])
                else:
                    self.redis.ttl[key] = arg
                    results.append(True)
        return results


class _BrokenRedis(_FakeRedis):
    def pipeline(self, transaction=True):
        raise ConnectionError("redis went away")


class _FakeEventsTable:
    """Postgres ``rate_limit_events`` stand-in (the fallback counter)."""

    def __init__(self):
        self.rows: list[str] = []
        self.connections = 0

    def connection(self):
        table = self
        table.connections += 1

        class Cursor:
            def __enter__(self):
                return self

            def __exit__(self, *exc):
                return False

            def execute(self, sql, params=None):
                sql = sql.strip()
                if sql.startswith("SELECT"):
                    self.row = {"hit_count": table.rows.count(params[0])}
                elif sql.startswith("INSERT"):
                    table.rows.append(params[0])

            def fetchone(self):
                return self.row

        class Conn:
            def __enter__(self):
                return self

            def __exit__(self, *exc):
                return False

            def cursor(self):
                return Cursor()

            def commit(self):
                pass

        return Conn()


@pytest.fixture
def redis(monkeypatch):
    fake = _FakeRedis()
    monkeypatch.setenv("REDIS_URL", "redis://fake:6379/0")
    cs._reset_for_tests()
    monkeypatch.setattr(cs, "_get_redis", lambda: fake)
    monkeypatch.setattr(
        rl, "get_db_connection", lambda: pytest.fail("Postgres used while Redis is configured")
    )
    yield fake
    cs._reset_for_tests()


@pytest.fixture
def no_redis(monkeypatch):
    monkeypatch.delenv("REDIS_URL", raising=False)
    cs._reset_for_tests()
    table = _FakeEventsTable()
    monkeypatch.setattr(rl, "get_db_connection", table.connection)
    yield table
    cs._reset_for_tests()


def _at(monkeypatch, seconds):
    monkeypatch.setattr(rl.time, "time", lambda: seconds)


# ---------- Redis backend ----------


def test_redis_counts_up_to_the_limit_then_denies(redis, monkeypatch):
    _at(monkeypatch, 1_000.0)
    service = rl.RateLimitService()

    results = [service.allow("rl:ai:user:x", limit=3, window_seconds=60) for _ in range(5)]

    assert results == [True, True, True, False, False]
    (key,) = redis.counts
    assert key.startswith("ratelimit:") and key.endswith(f":{1_000 // 60}")
    assert "rl:ai:user:x" not in key  # only the hash of the bucket is stored
    assert redis.ttl[key] == 60


def test_redis_buckets_are_independent_and_reset_each_window(redis, monkeypatch):
    service = rl.RateLimitService()
    _at(monkeypatch, 120.0)
    assert service.allow("a", limit=1, window_seconds=60)
    assert not service.allow("a", limit=1, window_seconds=60)
    assert service.allow("b", limit=1, window_seconds=60)

    _at(monkeypatch, 180.0)  # next window
    assert service.allow("a", limit=1, window_seconds=60)


def test_redis_limit_holds_across_workers(redis, monkeypatch):
    """Several workers (threads, separate services) share one counter per bucket."""
    _at(monkeypatch, 5_000.0)
    allowed = []
    lock = threading.Lock()

    def worker():
        service = rl.RateLimitService()
        for _ in range(10):
            ok = service.allow("shared", limit=12, window_seconds=60)
            with lock:
                allowed.append(ok)

    threads = [threading.Thread(target=worker) for _ in range(4)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()

    assert allowed.count(True) == 12
    assert allowed.count(False) == 28


def test_enforce_rate_limit_returns_429_from_the_redis_counter(redis, monkeypatch):
    _at(monkeypatch, 9_000.0)
    request = SimpleNamespace(client=SimpleNamespace(host="203.0.113.9"), headers={})
    tier = rlp._Policy("redis_test", 10, 60, 2, 60)

    rlp.enforce_rate_limit(request, "scope", tier=tier)
    rlp.enforce_rate_limit(request, "scope", tier=tier)
    with pytest.raises(HTTPException) as exc:
        rlp.enforce_rate_limit(request, "scope", tier=tier)

    assert exc.value.status_code == 429
    assert exc.value.headers["Retry-After"] == "60"


def test_non_positive_limit_still_denies_without_touching_redis(redis):
    assert rl.RateLimitService().allow("x", limit=0, window_seconds=60) is False
    assert redis.counts == {}


# ---------- without Redis: unchanged Postgres counter ----------


def test_without_redis_the_shared_counter_is_not_used(no_redis):
    assert cs.cache_incr("anything", 60) is None


def test_without_redis_postgres_counts_exactly_as_before(no_redis):
    service = rl.RateLimitService()

    results = [service.allow("pg", limit=2, window_seconds=60) for _ in range(3)]

    assert results == [True, True, False]
    assert len(no_redis.rows) == 2  # denied hits are not recorded
    assert no_redis.connections == 3


def test_a_failing_redis_falls_back_to_postgres(monkeypatch):
    monkeypatch.setenv("REDIS_URL", "redis://fake:6379/0")
    cs._reset_for_tests()
    monkeypatch.setattr(cs, "_get_redis", lambda: _BrokenRedis())
    table = _FakeEventsTable()
    monkeypatch.setattr(rl, "get_db_connection", table.connection)
    try:
        service = rl.RateLimitService()
        assert service.allow("fallback", limit=1, window_seconds=60)
        assert not service.allow("fallback", limit=1, window_seconds=60)
        assert table.connections == 2
    finally:
        cs._reset_for_tests()
