"""What the app can do with an idea, through the API key routes."""

from unittest.mock import AsyncMock

import pytest
from app.db.database import InMemoryDatabaseClient
from app.routes import api_v1_routes as api
from fastapi import FastAPI
from fastapi.testclient import TestClient

DECK = "# Slide 1: Pantry\n\nFills itself in."


@pytest.fixture
def db(monkeypatch):
    db = InMemoryDatabaseClient()
    for idea_id, owner in (("mine", "me"), ("theirs", "you")):
        db._store["ideas"].append(
            {
                "idea_id": idea_id,
                "user_id": owner,
                "title": "Pantry",
                "description": "<p>New</p>",
                "pitch_deck": DECK,
            }
        )
    db._store["users"].extend(
        [
            {"user_id": "me", "email": "me@test.dev", "username": "Me"},
            {"user_id": "asha", "email": "asha@test.dev", "username": "Asha"},
        ]
    )
    db._store["idea_versions"].append(
        {
            "version_id": "v1",
            "idea_id": "mine",
            "version_number": 1,
            "title": "Old",
            "description": "<p>Old</p>",
            "created_by": "me",
            "created_at": "2026-12-01T00:00:00",
            "version_kind": "auto",
        }
    )
    monkeypatch.setattr(api, "db_client", db)
    monkeypatch.setattr(api, "_record_usage", lambda *a, **k: None)
    monkeypatch.setattr("app.graphql.resolvers.collaboration.after_restore", AsyncMock())
    return db


def _client(*scopes):
    app = FastAPI()
    app.include_router(api.router)
    app.include_router(api.files_router)
    app.dependency_overrides[api.api_key_auth] = lambda: {
        "key_id": "k",
        "client_id": "c",
        "user_id": "me",
        "tier": "free",
        "limits": {},
        "scopes": list(scopes),
    }
    return TestClient(app)


@pytest.fixture
def client(db):
    return _client("ideas.read", "ideas.write")


BASE = "/api/v1/ideas/mine"


def test_versions_can_be_read_and_put_back(client, db):
    versions = client.get(f"{BASE}/versions").json()["data"]
    assert [(v["version_id"], v["kind"]) for v in versions] == [("v1", "auto")]
    assert client.post(f"{BASE}/versions/v1/restore").json()["title"] == "Old"
    assert db._store["ideas"][0]["description"] == "<p>Old</p>"


def test_the_deck_can_be_read_shared_downloaded_and_turned_off(client):
    assert client.get(f"{BASE}/deck").json()["url"] is None
    url = client.put(f"{BASE}/deck/share").json()["url"]
    assert "/deck/" in url and client.get(f"{BASE}/deck").json()["url"] == url
    pdf = client.get(f"{BASE}/deck.pdf")
    assert (
        pdf.content.startswith(b"%PDF")
        and "pantry-pitch-deck.pdf" in pdf.headers["content-disposition"]
    )
    assert client.get(f"{BASE}/deck.pptx").content[:2] == b"PK"
    assert client.get(f"{BASE}/deck.exe").status_code == 400
    assert client.delete(f"{BASE}/deck/share").json()["url"] is None
    assert client.get("/api/deck-files/nope").status_code == 404


def test_people_can_be_invited_changed_and_removed(client):
    people = f"{BASE}/collaborators"
    assert client.post(people, json={"email": "asha@test.dev", "role": "viewer"}).status_code == 200
    assert client.patch(f"{people}/asha", json={"role": "editor"}).json()["role"] == "editor"
    assert ("asha", "editor") in [
        (p["user_id"], p["role"]) for p in client.get(people).json()["data"]
    ]
    assert client.patch(f"{people}/asha", json={"role": "owner"}).status_code == 400
    assert client.delete(f"{people}/asha").json()["deleted"]


def test_market_research_reads_the_saved_idea(client, monkeypatch):
    from app.graphql.types.ideas import IdeaLandscape

    read = AsyncMock(
        return_value=IdeaLandscape(
            query="q", terms=["pantry"], items=[], sources=[], ai_available=False
        )
    )
    monkeypatch.setattr("app.graphql.resolvers.ideas.read_landscape", read)
    monkeypatch.setattr("app.services.ai.user_keys.load_user_key", lambda user_id: None)
    assert client.get(f"{BASE}/market-research").json()["terms"] == ["pantry"]
    assert read.await_args.args[1:4] == ("me", "<p>New</p>", "Pantry")


PATHS = [
    ("get", "/versions"),
    ("post", "/versions/v1/restore"),
    ("get", "/deck"),
    ("get", "/deck.pdf"),
    ("put", "/deck/share"),
    ("delete", "/deck/share"),
    ("get", "/collaborators"),
    ("delete", "/collaborators/asha"),
    ("get", "/market-research"),
]


@pytest.mark.parametrize("method,path", PATHS)
def test_other_peoples_ideas_and_read_only_keys_are_refused(db, client, method, path):
    assert client.request(method, f"/api/v1/ideas/theirs{path}").status_code == 403
    if method != "get":
        assert _client("ideas.read").request(method, BASE + path).status_code == 403
