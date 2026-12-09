"""Auth runs once per request, and session touches are throttled."""

from contextlib import contextmanager

import pytest
from fastapi import HTTPException
from starlette.requests import Request

from app.auth import current_user
from app.services.identity import sessions


def _request(ua: str = "test-agent") -> Request:
    return Request(
        {
            "type": "http",
            "method": "POST",
            "path": "/graphql",
            "headers": [(b"user-agent", ua.encode())],
            "client": ("127.0.0.1", 1234),
        }
    )


def test_user_id_is_resolved_once_per_request(monkeypatch):
    calls = {"n": 0}

    def resolve(_request):
        calls["n"] += 1
        return "user-1"

    monkeypatch.setattr(current_user, "_resolve_current_user_id", resolve)
    request = _request()
    assert current_user.get_current_user_id(request) == "user-1"
    assert current_user.get_current_user_id(request) == "user-1"
    assert current_user.get_current_user_id_optional(request) == "user-1"
    assert calls["n"] == 1
    # A new request validates again.
    assert current_user.get_current_user_id(_request()) == "user-1"
    assert calls["n"] == 2


def test_auth_failure_is_cached_and_reraised(monkeypatch):
    calls = {"n": 0}

    def resolve(_request):
        calls["n"] += 1
        raise HTTPException(status_code=401, detail="Missing token")

    monkeypatch.setattr(current_user, "_resolve_current_user_id", resolve)
    request = _request()
    for _ in range(2):
        with pytest.raises(HTTPException):
            current_user.get_current_user_id(request)
    assert current_user.get_current_user_id_optional(request) is None
    assert calls["n"] == 1


def test_touch_session_is_throttled_unless_client_changes(monkeypatch):
    writes = {"n": 0}

    class _Cursor:
        def execute(self, *_a, **_k):
            writes["n"] += 1

        def fetchone(self):
            return {}

        def __enter__(self):
            return self

        def __exit__(self, *_a):
            return False

    class _Conn:
        def cursor(self):
            return _Cursor()

        def commit(self):
            pass

    @contextmanager
    def fake_conn():
        yield _Conn()

    monkeypatch.setattr(sessions, "get_db_connection", fake_conn)
    monkeypatch.setattr(sessions, "get_db_read_connection", fake_conn)
    monkeypatch.setattr(sessions, "_recent_touches", {})

    sessions.touch_session("s1", _request())
    first = writes["n"]
    assert first > 0
    sessions.touch_session("s1", _request())
    assert writes["n"] == first  # within the interval: no write
    sessions.touch_session("s1", _request(ua="other-browser"))
    assert writes["n"] > first  # client changed: written for auditing


# --- One round trip per request, cached briefly per session ------------------

import jwt  # noqa: E402

from app.graphql import schema as graphql_schema  # noqa: E402
from app.security import permissions  # noqa: E402


class _FakeDb:
    """Counts connections, BEGIN/COMMITs and statements like a pooled psycopg2 link."""

    def __init__(self, user_row=None):
        self.connections = 0
        self.commits = 0
        self.statements: list[str] = []
        self.session_row = {
            "last_seen_at": None,
            "created_at": None,
            "request_ip": "127.0.0.1",
            "user_agent": "test-agent",
            "user_found": True,
            "disabled_at": None,
            "is_admin": False,
            "is_guest": False,
            "role": "",
            "sso_tenant_id": None,
            **(user_row or {}),
        }
        self.revoked = False
        db = self

        class _Cursor:
            def __init__(self):
                self._result = None

            def execute(self, sql, params=()):
                db.statements.append(" ".join(sql.split()))
                if "FROM user_sessions s" in sql:
                    self._result = None if db.revoked else dict(db.session_row)
                elif "WITH prior" in sql:
                    self._result = {"request_ip": "127.0.0.1", "user_agent": "test-agent"}
                elif "FROM users" in sql:
                    self._result = dict(db.session_row)
                else:
                    self._result = None
                self.rowcount = 1

            def fetchone(self):
                return self._result

            def __enter__(self):
                return self

            def __exit__(self, *_a):
                return False

        class _Conn:
            autocommit = False

            def cursor(self):
                return _Cursor()

            def commit(self):
                db.commits += 1

        @contextmanager
        def connect():
            db.connections += 1
            yield _Conn()

        self.connect = connect

    def round_trips(self) -> int:
        # Statements plus the BEGIN/COMMIT pairs of transactional checkouts.
        return len(self.statements) + 2 * self.commits


@pytest.fixture
def fake_db(monkeypatch):
    db = _FakeDb()
    for name in ("get_db_connection", "get_db_read_connection"):
        monkeypatch.setattr(sessions, name, db.connect)
    monkeypatch.setattr(permissions, "get_db_connection", db.connect)
    monkeypatch.setattr(sessions, "_recent_touches", {})
    sessions._reset_auth_cache_for_tests()
    yield db
    sessions._reset_auth_cache_for_tests()


def _authed_request(sid="sess-1", ua="test-agent") -> Request:
    token = jwt.encode(
        {"sub": "user-1", "sid": sid}, current_user.SESSION_SECRET, algorithm="HS256"
    )
    return Request(
        {
            "type": "http",
            "method": "POST",
            "path": "/graphql",
            "headers": [(b"user-agent", ua.encode()), (b"authorization", f"Bearer {token}".encode())],
            "client": ("127.0.0.1", 1234),
        }
    )


def _graphql_request_auth(request):
    """What one authenticated GraphQL request does: prime, gate, RBAC, resolver."""
    current_user.prime_request_auth(request)
    uid = current_user.get_current_user_id(request)
    principal = graphql_schema._request_principal(request, uid)
    assert current_user.get_current_user_id(request) == uid
    return uid, principal


def test_first_request_is_two_round_trips_and_rbac_reuses_the_row(fake_db):
    uid, principal = _graphql_request_auth(_authed_request())
    assert uid == "user-1"
    assert principal.role == "member" and principal.has("account.read")
    # One joined session+user read and one combined touch statement, no BEGIN/COMMIT.
    assert fake_db.connections == 2
    assert fake_db.commits == 0
    assert fake_db.round_trips() == 2
    assert not any("FROM users WHERE" in s for s in fake_db.statements)


def test_later_requests_hit_no_database_within_the_cache_window(fake_db):
    _graphql_request_auth(_authed_request())
    before = fake_db.round_trips()
    for _ in range(5):
        _graphql_request_auth(_authed_request())
    assert fake_db.round_trips() == before


def test_revoking_a_session_drops_it_from_the_cache(fake_db):
    _graphql_request_auth(_authed_request())
    sessions.revoke_session("sess-1", "user-1")
    fake_db.revoked = True
    with pytest.raises(HTTPException) as exc:
        current_user.get_current_user_id(_authed_request())
    assert exc.value.status_code == 401


def test_disabling_a_user_takes_effect_in_this_process_at_once(fake_db):
    _graphql_request_auth(_authed_request())
    fake_db.session_row["disabled_at"] = "2026-12-08"
    sessions.invalidate_session_auth(user_id="user-1")
    with pytest.raises(HTTPException) as exc:
        current_user.get_current_user_id(_authed_request())
    assert exc.value.status_code == 403


def test_cached_entries_expire(fake_db, monkeypatch):
    _graphql_request_auth(_authed_request())
    first = len(fake_db.statements)
    clock = sessions.time.monotonic() + sessions.AUTH_CACHE_TTL_SECONDS + 1
    monkeypatch.setattr(sessions.time, "monotonic", lambda: clock)
    current_user.get_current_user_id(_authed_request())
    assert any("FROM user_sessions s" in s for s in fake_db.statements[first:])


def test_admin_row_from_the_join_drives_rbac(fake_db):
    fake_db.session_row["is_admin"] = True
    _, principal = _graphql_request_auth(_authed_request())
    assert principal.is_admin and principal.role == "admin"


def test_joined_query_failure_falls_back_to_separate_checks(monkeypatch, fake_db):
    def broken(*_a, **_k):
        raise RuntimeError("column missing")

    monkeypatch.setattr(current_user, "load_session_auth", broken)
    monkeypatch.setattr(current_user, "is_session_active", lambda *a, **k: False)
    with pytest.raises(HTTPException) as exc:
        current_user.get_current_user_id(_authed_request())
    assert exc.value.status_code == 401


def test_auth_cache_is_bounded(fake_db, monkeypatch):
    monkeypatch.setattr(sessions, "AUTH_CACHE_MAX_ENTRIES", 3)
    for i in range(5):
        sessions.remember_session_auth(f"s{i}", "user-1", {"user_found": True})
    assert len(sessions._auth_cache) == 3
    assert sessions.cached_session_auth("s0", "user-1") is None
    assert sessions.cached_session_auth("s4", "user-1") is not None
    assert sessions.cached_session_auth("s4", "someone-else") is None
