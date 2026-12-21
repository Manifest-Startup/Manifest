"""Sign in with Apollo (OAuth 2.0 for partners) instead of pasting an Apollo.io key.

The saved-key path must keep working unchanged: the sign-in token lives in its own
integration row (``apollo_oauth``), wins when present, and never replaces a saved key.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from app.services.integrations import discovery_connectors as connectors

USER = "11111111-1111-1111-1111-111111111111"


def test_scopes_cover_exactly_the_calls_manifest_makes():
    # One scope per Apollo endpoint Manifest calls (docs.apollo.io "Endpoint essentials").
    assert connectors.APOLLO_OAUTH_SCOPES == [
        "read_user_profile",
        "mixed_companies_search",
        "mixed_people_api_search",
        "people_match",
    ]


def test_oauth_provider_is_registered_under_its_own_service_id():
    from app.routes.oauth_routes import OAUTH_PROVIDERS

    config = OAUTH_PROVIDERS["apollo"]
    assert config["auth_url"] == "https://app.apollo.io/#/oauth/authorize"
    assert config["token_url"] == "https://app.apollo.io/api/v1/oauth/token"
    assert config["scopes"] == connectors.APOLLO_OAUTH_SCOPES
    assert (config["client_id_env"], config["client_secret_env"]) == (
        "APOLLO_CLIENT_ID",
        "APOLLO_CLIENT_SECRET",
    )
    # Never "apollo": that row holds a key someone may have saved.
    assert config["service_id"] == "apollo_oauth"


def test_sign_in_token_is_sent_as_bearer_and_a_saved_key_as_x_api_key():
    bearer = connectors._apollo_headers(connectors.ApolloAuth("tok"))
    assert bearer["Authorization"] == "Bearer tok" and "X-Api-Key" not in bearer
    keyed = connectors._apollo_headers("saved-key")
    assert keyed["X-Api-Key"] == "saved-key" and "Authorization" not in keyed


def test_sign_in_comes_first_then_the_saved_key_then_manifests(monkeypatch):
    from app.services.ai import user_keys

    monkeypatch.setenv("APOLLO_API_KEY", "platform-key")
    monkeypatch.setattr(user_keys, "load_user_key", lambda uid, service_id="openai": "own-key")
    monkeypatch.setattr(connectors, "apollo_oauth_for", lambda uid: connectors.ApolloAuth("t"))
    assert connectors.apollo_key_source(USER) == (connectors.ApolloAuth("t"), "oauth")
    monkeypatch.setattr(connectors, "apollo_oauth_for", lambda uid: None)
    assert connectors.apollo_key_source(USER) == ("own-key", "user")


def test_a_broken_sign_in_falls_back_to_the_saved_key(monkeypatch):
    from app.services.ai import user_keys

    def broken(uid):
        raise RuntimeError("refresh failed")

    monkeypatch.setattr(connectors, "apollo_oauth_for", broken)
    monkeypatch.setattr(user_keys, "load_user_key", lambda uid, service_id="openai": "own-key")
    assert connectors.apollo_key_source(USER) == ("own-key", "user")


def _row(expires_at):
    return {"user_id": USER, "service_id": "apollo_oauth", "expires_at": expires_at}


def test_token_is_refreshed_a_day_before_it_expires(monkeypatch):
    from app.services.integrations import token_crypto

    monkeypatch.setenv("APOLLO_CLIENT_ID", "cid")
    monkeypatch.setenv("APOLLO_CLIENT_SECRET", "secret")
    soon = datetime.now(UTC) + timedelta(hours=2)
    monkeypatch.setattr(connectors, "_apollo_oauth_row", lambda uid: _row(soon))
    monkeypatch.setattr(token_crypto, "decrypt_integration_tokens", lambda row: ("old", "r1"))
    refreshed = []
    monkeypatch.setattr(
        connectors,
        "_refresh_apollo_token",
        lambda uid, refresh: refreshed.append(refresh) or "new",
    )
    assert connectors.apollo_oauth_for(USER) == connectors.ApolloAuth("new")
    assert refreshed == ["r1"]


def test_a_fresh_token_is_used_without_refreshing(monkeypatch):
    from app.services.integrations import token_crypto

    monkeypatch.setenv("APOLLO_CLIENT_ID", "cid")
    monkeypatch.setenv("APOLLO_CLIENT_SECRET", "secret")
    later = datetime.now(UTC) + timedelta(days=20)
    monkeypatch.setattr(connectors, "_apollo_oauth_row", lambda uid: _row(later))
    monkeypatch.setattr(token_crypto, "decrypt_integration_tokens", lambda row: ("tok", "r1"))
    monkeypatch.setattr(
        connectors,
        "_refresh_apollo_token",
        lambda uid, refresh: (_ for _ in ()).throw(AssertionError),
    )
    assert connectors.apollo_oauth_for(USER) == connectors.ApolloAuth("tok")


def test_no_sign_in_row_means_no_token(monkeypatch):
    monkeypatch.setattr(connectors, "_apollo_oauth_row", lambda uid: None)
    assert connectors.apollo_oauth_for(USER) is None


def test_refresh_saves_the_rotated_pair(monkeypatch):
    class Response:
        status_code = 200

        @staticmethod
        def json():
            return {"access_token": "a2", "refresh_token": "r2", "expires_in": 2592000}

    calls = {}

    def post(url, data, headers, timeout):
        calls.update(url=url, data=data)
        return Response()

    monkeypatch.setenv("APOLLO_CLIENT_ID", "cid")
    monkeypatch.setenv("APOLLO_CLIENT_SECRET", "secret")
    monkeypatch.setattr(connectors.requests, "post", post)
    stored = []
    monkeypatch.setattr(connectors, "_store_apollo_tokens", lambda uid, t: stored.append(t))
    assert connectors._refresh_apollo_token(USER, "r1") == "a2"
    assert calls["url"] == connectors.APOLLO_TOKEN_URL
    assert calls["data"]["grant_type"] == "refresh_token" and calls["data"]["refresh_token"] == "r1"
    assert stored and stored[0]["refresh_token"] == "r2"


def test_sign_in_is_off_until_both_credentials_are_set(monkeypatch):
    monkeypatch.delenv("APOLLO_CLIENT_ID", raising=False)
    monkeypatch.delenv("APOLLO_CLIENT_SECRET", raising=False)
    assert connectors.apollo_sign_in_ready() is False
    monkeypatch.setenv("APOLLO_CLIENT_ID", "cid")
    assert connectors.apollo_sign_in_ready() is False
    monkeypatch.setenv("APOLLO_CLIENT_SECRET", "secret")
    assert connectors.apollo_sign_in_ready() is True


def test_apollo_oauth_cannot_be_added_as_a_bare_partner():
    import pytest
    from app.services.integrations.connections import normalize_service_id

    with pytest.raises(ValueError):
        normalize_service_id("apollo_oauth")
