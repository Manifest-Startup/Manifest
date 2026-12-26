"""API keys on GraphQL: the owner's work, within the key's scopes (ADR 0034)."""

import pytest
from app.auth import current_user
from app.graphql.schema import API_KEY_BLOCKED_FIELDS, _api_key_refusal, _DefaultDenyAuthExtension
from app.routes import api_v1_routes as api
from app.security.permissions import api_key_permissions
from fastapi import FastAPI, HTTPException, Request
from fastapi.testclient import TestClient

KEY = "Bearer manifest_sk_test"
FIELDS = _DefaultDenyAuthExtension.FIELD_PERMISSIONS


def _request(headers=None):
    raw = [(k.encode(), v.encode()) for k, v in (headers or {}).items()]
    return Request({"type": "http", "headers": raw})


def _refused(scopes, field):
    request = _request()
    request.scope[current_user._API_KEY_SCOPES] = scopes
    return _api_key_refusal(request, field, FIELDS.get(field))


@pytest.fixture
def used(monkeypatch):
    calls = []
    info = {"key_id": "k", "client_id": "c", "user_id": "me", "tier": "free", "scopes": ["read"]}
    monkeypatch.setattr(api.api_key_auth.__class__, "check", lambda self, auth: info)
    monkeypatch.setattr(api, "_record_usage", lambda *a, **k: calls.append(a[1]))
    monkeypatch.setattr(current_user, "_user_disabled", lambda user_id, row: False)
    return calls


def test_a_key_signs_in_its_owner_and_is_counted(used):
    request = _request({"authorization": KEY})
    api.graphql_api_key(request)
    assert current_user.get_current_user_id(request) == "me"
    assert current_user.api_key_scopes(request) == ["read"]
    assert used == ["POST /graphql"]


def test_a_browser_session_wins_and_other_tokens_are_left_alone(used):
    for headers in (
        {"authorization": KEY, "cookie": "session_token=x"},
        {"authorization": "Bearer x"},
    ):
        request = _request(headers)
        api.graphql_api_key(request)
        assert current_user.api_key_scopes(request) is None
    assert used == []


def test_a_disabled_account_is_refused(used, monkeypatch):
    monkeypatch.setattr(current_user, "_user_disabled", lambda user_id, row: True)
    with pytest.raises(HTTPException) as caught:
        api.graphql_api_key(_request({"authorization": KEY}))
    assert caught.value.status_code == 403 and used == []


def test_scopes_reach_only_their_part():
    assert _refused(["read"], "searchKnowledge") is None
    assert "ideas.write" in _refused(["read"], "updateIdea")
    assert "account.read" in _refused(["read", "write"], "myInbox")
    assert _refused(["account.read"], "myInbox") is None
    assert _refused(["*"], "sendMessage") is None


def test_no_key_can_administer_or_end_the_account():
    everything = ["*", "admin.users.write", "admin.cost.read", "sessions.manage", "api_keys.manage"]
    assert not {p for p in api_key_permissions(everything) if p.startswith("admin.")}
    for field in (*API_KEY_BLOCKED_FIELDS, "mySessions", "adminSetUserRole", "adminCostOverview"):
        assert field in FIELDS, field
        assert _refused(everything, field), field


def test_a_signed_in_person_is_not_held_to_key_scopes():
    assert _api_key_refusal(_request(), "myInbox", "account.read") is None


def test_other_routes_still_refuse_keys():
    app = FastAPI()

    @app.get("/session")
    def session(request: Request):
        return {"user": current_user.get_current_user_id(request)}

    assert TestClient(app).get("/session", headers={"authorization": KEY}).status_code == 401
