"""Hand-offs: the steps an agent asks the person to do in their own browser (ADR 0027)."""

from __future__ import annotations

import time
from datetime import UTC, datetime, timedelta
from unittest.mock import MagicMock

import jwt
import pytest
from app.auth import current_user
from app.routes import handoff_routes
from app.services.goals import policy
from app.services.identity import handoffs
from cli_fakes import sessions  # noqa: F401 - pytest fixture
from fastapi import FastAPI
from fastapi.testclient import TestClient

SITE = "https://manifeststartup.com"
PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 32


def _link(action: str, user_id: str = "u1", session_id: str | None = "agent-sid", params=None):
    return handoffs.create(
        user_id=user_id, session_id=session_id, action=action, site_origin=SITE, params=params
    )


def _token(link: handoffs.HandoffLink) -> str:
    return link.url.split("?t=", 1)[1]


@pytest.fixture
def app(sessions, monkeypatch):  # noqa: F811
    monkeypatch.setattr(handoff_routes, "_is_guest", lambda uid: uid in sessions.guests)
    monkeypatch.setattr(
        handoff_routes,
        "record_security_event",
        lambda event, **kw: sessions.events.append((event, kw)),
    )
    monkeypatch.setattr("app.routes.cli_auth_routes.DEMO_MODE", False)
    application = FastAPI()
    application.include_router(handoff_routes.router)
    return application


@pytest.fixture
def browser(app):
    client = TestClient(app, follow_redirects=False)
    client.cookies.set("session_token", current_user.create_session_token("u1", "ada@example.com"))
    return client


def _confirm(page_html: str) -> str:
    return page_html.split('name="confirm" value="')[1].split('"')[0]


# -- links ---------------------------------------------------------------------------------


def test_a_link_is_signed_bound_and_short_lived():
    link = _link(handoffs.STEP_UP)
    assert link.url.startswith(f"{SITE}{handoffs.HANDOFF_PATH}?t=")
    assert "fresh confirmation" in link.message
    handoff = handoffs.read(_token(link))
    assert (handoff.user_id, handoff.session_id, handoff.action) == ("u1", "agent-sid", "step_up")
    assert link.expires_at - time.time() <= handoffs.TTL_SECONDS
    with pytest.raises(handoffs.HandoffError, match="isn't valid"):
        handoffs.read(_token(link)[:-3] + "abc")
    expired = handoffs.create(
        user_id="u1", session_id="s", action="step_up", site_origin=SITE, now=time.time() - 3600
    )
    with pytest.raises(handoffs.HandoffError, match="expired"):
        handoffs.read(_token(expired))


def test_step_up_needs_the_agent_session_that_asked():
    with pytest.raises(handoffs.HandoffError):
        _link(handoffs.STEP_UP, session_id=None)
    with pytest.raises(handoffs.HandoffError):
        _link("make_me_admin")


# -- the page ------------------------------------------------------------------------------


def test_an_agent_cannot_open_its_own_handoff(browser):
    token = _token(_link(handoffs.OPENAI_KEY))
    response = browser.get(
        handoffs.HANDOFF_PATH, params={"t": token}, headers={"authorization": "Bearer x"}
    )
    assert response.status_code == 403
    assert "your agent can&#x27;t open it for you" in response.text


def test_signed_out_people_sign_in_first(app):
    token = _token(_link(handoffs.OPENAI_KEY))
    response = TestClient(app, follow_redirects=False).get(
        handoffs.HANDOFF_PATH, params={"t": token}
    )
    assert response.status_code == 303
    assert response.headers["location"].startswith("/login?next=")


def test_a_link_for_someone_else_is_refused(browser):
    token = _token(_link(handoffs.OPENAI_KEY, user_id="someone-else"))
    response = browser.get(handoffs.HANDOFF_PATH, params={"t": token})
    assert response.status_code == 403
    assert "different Manifest account" in response.text


def test_sensitive_handoffs_need_a_fresh_sign_in(app, sessions):  # noqa: F811
    stale = jwt.encode(
        {
            "sub": "u1",
            "sid": sessions.create("u1", None),
            "auth_iat": int(time.time()) - 3600,
            "exp": datetime.now(UTC) + timedelta(hours=1),
        },
        current_user.SESSION_SECRET,
        algorithm="HS256",
    )
    client = TestClient(app, follow_redirects=False)
    client.cookies.set("session_token", stale)
    token = _token(_link(handoffs.STEP_UP))
    response = client.get(handoffs.HANDOFF_PATH, params={"t": token})
    assert response.status_code == 303
    assert response.headers["location"].startswith("/api/auth/open-media/start?next=")
    again = client.get(handoffs.HANDOFF_PATH, params={"t": token, "reauth": "1"})
    assert again.status_code == 401
    # A key doesn't need a fresh sign-in, only the right person.
    key_page = client.get(handoffs.HANDOFF_PATH, params={"t": _token(_link(handoffs.OPENAI_KEY))})
    assert key_page.status_code == 200 and 'type="password"' in key_page.text


def test_the_form_needs_its_csrf_token(browser):
    token = _token(_link(handoffs.STEP_UP))
    response = browser.post(handoffs.HANDOFF_PATH, data={"t": token, "confirm": "forged"})
    assert response.status_code == 403


def test_confirming_lets_the_agent_session_pass_step_up(browser, monkeypatch, sessions):  # noqa: F811
    granted = []
    monkeypatch.setattr(
        handoffs, "grant_step_up", lambda handoff, **kw: granted.append(handoff.session_id)
    )
    token = _token(_link(handoffs.STEP_UP))
    page = browser.get(handoffs.HANDOFF_PATH, params={"t": token})
    assert page.status_code == 200 and "Confirm it&#x27;s you" in page.text
    done = browser.post(handoffs.HANDOFF_PATH, data={"t": token, "confirm": _confirm(page.text)})
    assert done.status_code == 200 and "Confirmed" in done.text
    assert granted == ["agent-sid"]
    assert sessions.events[-1][0] == "step_up_granted_to_agent"


def test_the_key_is_saved_on_the_page_and_never_echoed(browser, monkeypatch):
    saved = []

    async def save(uid, key):
        saved.append((uid, key))

    monkeypatch.setattr("app.services.ai.user_keys.save_user_key", save)
    token = _token(_link(handoffs.OPENAI_KEY))
    page = browser.get(handoffs.HANDOFF_PATH, params={"t": token})
    done = browser.post(
        handoffs.HANDOFF_PATH,
        data={"t": token, "confirm": _confirm(page.text), "api_key": "sk-secret-123"},
    )
    assert done.status_code == 200 and "Key saved" in done.text
    assert "sk-secret-123" not in done.text
    assert saved == [("u1", "sk-secret-123")]


def test_a_bad_key_is_shown_again_to_fix(browser, monkeypatch):
    from app.services.ai.user_keys import InvalidOpenAIKeyError

    async def reject(uid, key):
        raise InvalidOpenAIKeyError("OpenAI rejected this key.")

    monkeypatch.setattr("app.services.ai.user_keys.save_user_key", reject)
    token = _token(_link(handoffs.OPENAI_KEY))
    page = browser.get(handoffs.HANDOFF_PATH, params={"t": token})
    retry = browser.post(
        handoffs.HANDOFF_PATH,
        data={"t": token, "confirm": _confirm(page.text), "api_key": "sk-bad"},
    )
    assert retry.status_code == 400
    assert "OpenAI rejected this key." in retry.text and "sk-bad" not in retry.text


def test_only_the_person_gives_a_standing_approval(browser, monkeypatch):
    grants = []
    monkeypatch.setattr(policy, "grant", lambda db, uid, **kw: grants.append((uid, kw)))
    monkeypatch.setattr("app.db.database.create_database_client", lambda: MagicMock())
    params = policy.check_grant("message.send", ["@Ana", "bo"], 3, 30, "")
    token = _token(_link(handoffs.STANDING_APPROVAL, params=params))
    page = browser.get(handoffs.HANDOFF_PATH, params={"t": token})
    assert "@ana, @bo" in page.text and "3 a week" in page.text and "30 days" in page.text
    browser.post(handoffs.HANDOFF_PATH, data={"t": token, "confirm": _confirm(page.text)})
    assert grants == [
        (
            "u1",
            {
                "action": "message.send",
                "recipients": ["ana", "bo"],
                "max_per_week": 3,
                "days": 30,
                "note": "",
            },
        )
    ]


def test_a_picture_is_picked_on_the_page(browser, monkeypatch):
    stored = []
    monkeypatch.setattr(
        "app.services.identity.profile_picture.store",
        lambda uid, data, ct: stored.append((uid, data, ct)) or "/p.png",
    )
    token = _token(_link(handoffs.PROFILE_PICTURE))
    page = browser.get(handoffs.HANDOFF_PATH, params={"t": token})
    assert 'enctype="multipart/form-data"' in page.text
    done = browser.post(
        handoffs.HANDOFF_PATH,
        data={"t": token, "confirm": _confirm(page.text)},
        files={"file": ("a.png", PNG, "image/png")},
    )
    assert done.status_code == 200
    assert stored == [("u1", PNG, "image/png")]


# -- validation shared with the app ---------------------------------------------------------


def test_standing_approvals_are_checked_before_anyone_is_asked():
    with pytest.raises(policy.ApprovalError):
        policy.check_grant("message.send", [], 3, 30)
    with pytest.raises(policy.ApprovalError):
        policy.check_grant("payment.send", ["ana"], 3, 30)
    with pytest.raises(policy.ApprovalError):
        policy.check_grant("message.send", ["ana"], 50, 30)


def test_profile_pictures_must_be_what_they_say():
    from app.services.identity import profile_picture

    with pytest.raises(profile_picture.ProfilePictureError, match="isn't the image type"):
        profile_picture.store("u1", b"<svg/>", "image/png")
    with pytest.raises(profile_picture.ProfilePictureError, match="https"):
        profile_picture.store_from_url("u1", "http://example.com/a.png")


def test_step_up_refusals_tell_agents_what_to_do():
    from app.security.step_up import STEP_UP_REQUIRED

    assert STEP_UP_REQUIRED.startswith("Re-authentication required")
    assert "request_step_up" in STEP_UP_REQUIRED


# -- GraphQL: agents get links, not refusals -------------------------------------------------


def _gql(query: str, db=None):
    import asyncio
    from types import SimpleNamespace
    from unittest.mock import patch

    from app.graphql.schema import schema

    request = MagicMock()
    request.headers = {"authorization": "Bearer agent-token", "user-agent": "claude-code/1.0"}
    request.cookies = {}
    loop = asyncio.new_event_loop()
    try:
        with (
            patch("app.graphql.schema.get_current_user_id", return_value="u1"),
            patch("app.graphql.resolvers.handoffs.get_current_user_id", return_value="u1"),
            patch("app.graphql.resolvers.integrations.get_current_user_id", return_value="u1"),
            patch(
                "app.graphql.resolvers.handoffs.get_current_session_id_optional",
                return_value="agent-sid",
            ),
            patch(
                "app.auth.current_user.get_current_session_id_optional", return_value="agent-sid"
            ),
            patch(
                "app.graphql.schema.resolve_principal",
                return_value=SimpleNamespace(has=lambda _: True),
            ),
            patch("app.services.identity.guest_workspace.fetch_user_is_guest", return_value=False),
        ):
            return loop.run_until_complete(
                schema.execute(query, context_value={"db": db or MagicMock(), "request": request})
            )
    finally:
        loop.close()


def test_request_step_up_returns_a_link_for_this_agent_session():
    result = _gql("mutation { requestStepUp { action url message checkWith expiresAt } }")
    assert not result.errors, result.errors
    link = result.data["requestStepUp"]
    assert link["action"] == "step_up"
    handoff = handoffs.read(link["url"].split("?t=", 1)[1])
    assert (handoff.user_id, handoff.session_id) == ("u1", "agent-sid")


def test_request_standing_authorization_validates_then_links():
    from app.db.database import InMemoryDatabaseClient
    from app.services.goals import consent

    bad = _gql("mutation { requestStandingAuthorization(recipients: []) { url } }")
    assert bad.errors and "between 1 and 20" in bad.errors[0].message
    db = InMemoryDatabaseClient()
    query = (
        'mutation { requestStandingAuthorization(recipients: ["@Ana"], maxPerWeek: 2, days: 14) '
        "{ url checkWith } }"
    )
    stranger = _gql(query, db)
    assert stranger.errors and "not on your contact list" in stranger.errors[0].message
    consent.add(db, "u1", "ana", basis="customer")
    ok = _gql(query, db)
    assert not ok.errors, ok.errors
    handoff = handoffs.read(ok.data["requestStandingAuthorization"]["url"].split("?t=", 1)[1])
    assert handoff.params["recipients"] == ["ana"] and handoff.params["days"] == 14
    assert ok.data["requestStandingAuthorization"]["checkWith"] == "standing_authorizations"


def test_keys_connect_through_a_link_never_through_chat(monkeypatch):
    monkeypatch.setattr("app.services.ai.user_keys.key_last4", lambda uid, sid="openai": None)
    result = _gql(
        'mutation { startIntegrationConnection(serviceId: "openai") { status message connectUrl } }'
    )
    assert not result.errors, result.errors
    connection = result.data["startIntegrationConnection"]
    assert connection["status"] == "needs_browser"
    assert handoffs.read(connection["connectUrl"].split("?t=", 1)[1]).action == "openai_key"
    monkeypatch.setattr("app.services.ai.user_keys.key_last4", lambda uid, sid="openai": "1234")
    again = _gql('mutation { startIntegrationConnection(serviceId: "apollo") { status } }')
    assert again.data["startIntegrationConnection"]["status"] == "already_connected"


def test_apollo_connects_by_signing_in_when_that_is_switched_on(monkeypatch):
    from app.services.integrations import discovery_connectors as connectors

    monkeypatch.setattr(connectors, "apollo_signed_in", lambda uid: False)
    monkeypatch.setattr(connectors, "apollo_sign_in_ready", lambda: True)
    result = _gql(
        'mutation { startIntegrationConnection(serviceId: "apollo") { status message connectUrl } }'
    )
    assert not result.errors, result.errors
    connection = result.data["startIntegrationConnection"]
    assert connection["status"] == "needs_browser"
    assert connection["connectUrl"].endswith("/account#apollo-key")
    assert "no key is pasted" in connection["message"]
    monkeypatch.setattr(connectors, "apollo_signed_in", lambda uid: True)
    again = _gql('mutation { startIntegrationConnection(serviceId: "apollo") { status } }')
    assert again.data["startIntegrationConnection"]["status"] == "already_connected"


def test_connectors_say_what_is_missing_and_how_to_connect_it(monkeypatch):
    from app.services.integrations import directory

    monkeypatch.setattr(
        directory,
        "_status",
        lambda service_id, user_id, stored: service_id == "github",
    )
    db = MagicMock()
    db.table.return_value.select.return_value.eq.return_value.execute.return_value.data = [
        {"service_id": "notion", "access_token": None}
    ]
    result = _gql(
        "{ connectors { serviceId kind connected unlocks tools howToConnect install } }", db
    )
    assert not result.errors, result.errors
    rows = {r["serviceId"]: r for r in result.data["connectors"]}
    assert {"open_media", "openai", "github", "gmail", "apollo", "google", "notion"} <= set(rows)
    assert rows["github"]["connected"] and rows["github"]["howToConnect"] == "Connected."
    assert "start_integration_connection" in rows["gmail"]["howToConnect"]
    assert rows["openai"]["kind"] == "key"
    assert "open-media" in rows["open_media"]["install"]
    assert rows["notion"]["kind"] == "partner"


# -- API keys --------------------------------------------------------------------------------


@pytest.fixture
def key_service(monkeypatch):
    from app.services.identity import api_keys

    made = []
    service = MagicMock()
    service.get_api_client.side_effect = (
        lambda cid: {"id": cid, "user_id": "u1"} if cid == "c1" else None
    )
    service.create_api_key.side_effect = lambda cid, name, days, scopes: made.append(cid) or {
        "id": "k1",
        "full_key": "manifest_sk_secret_value",
    }
    monkeypatch.setattr(api_keys, "api_key_service", service)
    return made


def test_an_api_key_is_shown_once_on_the_page_only(browser, key_service, sessions):  # noqa: F811
    token = _token(_link(handoffs.API_KEY, params={"client_id": "c1", "name": "CI"}))
    page = browser.get(handoffs.HANDOFF_PATH, params={"t": token})
    assert page.status_code == 200 and "Create an API key" in page.text and "CI" in page.text
    assert "manifest_sk_" not in page.text
    done = browser.post(handoffs.HANDOFF_PATH, data={"t": token, "confirm": _confirm(page.text)})
    assert done.status_code == 200 and "manifest_sk_secret_value" in done.text
    assert done.headers["cache-control"] == "no-store"
    assert key_service == ["c1"] and sessions.events[-1][0] == "api_key_created"
    again = browser.post(handoffs.HANDOFF_PATH, data={"t": token, "confirm": _confirm(page.text)})
    assert again.status_code == 400 and "already used" in again.text and key_service == ["c1"]


def test_request_api_key_checks_the_client_is_yours(key_service):
    theirs = _gql('mutation { requestApiKey(clientId: "c2") { url } }')
    assert theirs.errors and "not found" in theirs.errors[0].message
    neither = _gql("mutation { requestApiKey { url } }")
    assert neither.errors and "either clientId" in neither.errors[0].message
    ok = _gql('mutation { requestApiKey(clientId: "c1", expiresDays: 30) { url checkWith } }')
    assert not ok.errors, ok.errors
    handoff = handoffs.read(ok.data["requestApiKey"]["url"].split("?t=", 1)[1])
    assert handoff.action == "api_key" and handoff.params["expires_days"] == 30
    assert ok.data["requestApiKey"]["checkWith"] == "keys_clients"
