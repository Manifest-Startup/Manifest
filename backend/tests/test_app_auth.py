"""Signing in to the Manifest app (ADR 0030): /api/auth/app/authorize and /api/auth/app/session."""

from __future__ import annotations

from urllib.parse import parse_qs, urlsplit

import pytest
from app.auth import current_user
from app.auth.current_user import require_user_id
from app.routes import app_auth_routes, auth_routes, cli_auth_routes
from cli_fakes import pkce_pair, sessions  # noqa: F401 - pytest fixture
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient

STATE = "state-1234567890"


@pytest.fixture
def app():
    application = FastAPI()
    application.include_router(app_auth_routes.router)
    application.include_router(auth_routes.router)

    @application.get("/whoami")
    def whoami(user_id: str = Depends(require_user_id)):
        return {"user_id": user_id}

    return application


@pytest.fixture
def browser(app, sessions, monkeypatch):  # noqa: F811
    """The system sign-in sheet, signed in as u1 just now."""
    monkeypatch.setattr(cli_auth_routes, "DEMO_MODE", False, raising=False)
    client = TestClient(app, follow_redirects=False)
    client.cookies.set("session_token", current_user.create_session_token("u1", "ada@example.com"))
    return client


def params(challenge: str, **extra) -> dict:
    return {"state": STATE, "code_challenge": challenge, "code_challenge_method": "S256", **extra}


def approve(client: TestClient, challenge: str) -> str:
    page = client.get("/api/auth/app/authorize", params=params(challenge))
    assert page.status_code == 200, page.text
    assert "Sign in to the Manifest app?" in page.text
    href = page.text.split('data-testid="app-allow" href="')[1].split('"')[0].replace("&amp;", "&")
    allowed = client.get(href)
    assert allowed.status_code == 303
    target = urlsplit(allowed.headers["location"])
    assert f"{target.scheme}://{target.netloc}" == "manifest://signed-in"
    query = parse_qs(target.query)
    assert query["state"] == [STATE]
    return query["code"][0]


APP_UA = "Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Mobile/15E148 ManifestApp/1.0.0"


def web_view(app) -> TestClient:
    """The app's web view: its user agent carries the app's name."""
    return TestClient(app, follow_redirects=False, headers={"user-agent": APP_UA})


def test_signed_out_sheet_signs_in_with_open_media_and_comes_back(app, sessions):  # noqa: F811
    _, challenge = pkce_pair()
    response = web_view(app).get("/api/auth/app/authorize", params=params(challenge))
    assert response.status_code == 303
    location = urlsplit(response.headers["location"])
    assert location.path == "/api/auth/open-media/start"
    next_path = parse_qs(location.query)["next"][0]
    assert next_path.startswith("/api/auth/app/authorize?")
    assert auth_routes.safe_next(next_path) == next_path  # survives the sign-in round trip


def test_confirmed_code_signs_the_web_view_in(app, browser):
    verifier, challenge = pkce_pair()
    code = approve(browser, challenge)

    view = web_view(app)
    response = view.post(
        "/api/auth/app/session",
        data={"code": code, "code_verifier": verifier, "next": "/ideas/i1"},
        headers={"sec-fetch-site": "none"},
    )
    assert response.status_code == 303
    assert response.headers["location"] == "/ideas/i1"
    assert view.get("/whoami").json() == {"user_id": "u1"}


def test_code_is_single_use_and_needs_the_verifier(app, browser):
    verifier, challenge = pkce_pair()
    code = approve(browser, challenge)
    wrong, _ = pkce_pair()
    assert (
        web_view(app)
        .post("/api/auth/app/session", data={"code": code, "code_verifier": wrong})
        .status_code
        == 400
    )
    assert (
        web_view(app)
        .post("/api/auth/app/session", data={"code": code, "code_verifier": verifier})
        .status_code
        == 303
    )
    assert (
        web_view(app)
        .post("/api/auth/app/session", data={"code": code, "code_verifier": verifier})
        .status_code
        == 400
    )


def test_a_form_on_another_site_cannot_redeem(app, browser):
    verifier, challenge = pkce_pair()
    code = approve(browser, challenge)
    response = web_view(app).post(
        "/api/auth/app/session",
        data={"code": code, "code_verifier": verifier},
        headers={"sec-fetch-site": "cross-site"},
    )
    assert response.status_code == 403


def test_the_confirm_link_is_bound_to_the_browser_session(app, browser, sessions):  # noqa: F811
    _, challenge = pkce_pair()
    page = browser.get("/api/auth/app/authorize", params=params(challenge))
    href = page.text.split('data-testid="app-allow" href="')[1].split('"')[0].replace("&amp;", "&")
    other = web_view(app)
    other.cookies.set("session_token", current_user.create_session_token("u2", "bob@example.com"))
    assert other.get(href).status_code == 403


def test_cancel_returns_access_denied_to_the_app(browser):
    _, challenge = pkce_pair()
    response = browser.get("/api/auth/app/authorize", params=params(challenge, deny="1"))
    location = urlsplit(response.headers["location"])
    assert location.scheme == "manifest"
    assert parse_qs(location.query)["error"] == ["access_denied"]


def test_bad_parameters_explain_instead_of_redirecting(browser):
    response = browser.get("/api/auth/app/authorize", params={"state": STATE})
    assert response.status_code == 400
    assert "location" not in response.headers


@pytest.mark.parametrize(
    "headers",
    [
        {"user-agent": "Mozilla/5.0 Safari/605.1.15"},  # an ordinary browser, not the app
        {"user-agent": APP_UA, "origin": "https://evil.test"},  # old browser, no Sec-Fetch-Site
    ],
)
def test_only_the_apps_own_navigation_can_redeem(app, browser, headers):
    verifier, challenge = pkce_pair()
    code = approve(browser, challenge)
    client = TestClient(app, follow_redirects=False)
    response = client.post(
        "/api/auth/app/session", data={"code": code, "code_verifier": verifier}, headers=headers
    )
    assert response.status_code == 403
