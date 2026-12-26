"""The linked Open Media photo becomes the profile picture unless the person chose another."""

import contextlib
import sqlite3
from types import SimpleNamespace

import pytest
from app.graphql.resolvers import account
from app.services.integrations.open_media import store

PHOTO = "https://om.test/new.jpg"
OLD = "https://om.test/old.jpg"


@pytest.fixture
def users(monkeypatch):
    """A real SQL ``users`` table, so the UPDATE's conditions are what is tested."""
    db = sqlite3.connect(":memory:")
    db.execute("CREATE TABLE users (user_id TEXT, profile_picture_url TEXT, gravatar_hash TEXT)")

    class Cursor:
        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

        def execute(self, sql, params):
            self.rowcount = db.execute(sql.replace("%s", "?"), params).rowcount

    @contextlib.contextmanager
    def connection():
        yield SimpleNamespace(cursor=Cursor, commit=db.commit)

    monkeypatch.setattr(store, "get_db_connection", connection)
    monkeypatch.setattr(store, "link_metadata", lambda uid: {"avatar_url": PHOTO})
    return db


@pytest.mark.parametrize(
    ("picture", "gravatar", "previous", "expected"),
    [
        (None, "", None, PHOTO),
        ("", None, None, PHOTO),
        (OLD, "", OLD, PHOTO),
        ("/generated/pdfs/upload.png", "", OLD, "/generated/pdfs/upload.png"),
        (None, "abc", None, None),
    ],
)
def test_photo_fills_gaps_but_never_replaces_a_choice(users, picture, gravatar, previous, expected):
    users.execute("INSERT INTO users VALUES ('u', ?, ?)", (picture, gravatar))
    applied = store.sync_profile_picture("u", previous=previous)
    assert users.execute("SELECT profile_picture_url FROM users").fetchone()[0] == expected
    assert applied == (PHOTO if expected == PHOTO else None)


def test_photo_removed_on_open_media_is_removed_here(users, monkeypatch):
    monkeypatch.setattr(store, "link_metadata", lambda uid: {"avatar_url": None})
    users.execute("INSERT INTO users VALUES ('u', ?, '')", (OLD,))
    store.sync_profile_picture("u", previous=OLD)
    assert users.execute("SELECT profile_picture_url FROM users").fetchone()[0] is None


def test_a_database_error_never_escapes(monkeypatch):
    def broken(_uid):
        raise RuntimeError("down")

    monkeypatch.setattr(store, "link_metadata", broken)
    assert store.sync_profile_picture("u") is None


@pytest.mark.parametrize(
    ("row", "expected"),
    [
        ({}, PHOTO),
        ({"profile_picture_url": "/mine.png"}, "/mine.png"),
        ({"gravatar_hash": "abc"}, None),
        ({"is_guest": True}, None),
    ],
)
def test_loading_the_account_picks_up_the_linked_photo(monkeypatch, row, expected):
    class Query:
        def __getattr__(self, _name):
            return lambda *a, **k: self

        def execute(self):
            base = {"user_id": "u", "email": "a@example.test", "created_at": None}
            return SimpleNamespace(data=base | row)

    monkeypatch.setattr(account.open_media_store, "sync_profile_picture", lambda uid: PHOTO)
    assert account._load_profile(Query(), "u").profile_picture_url == expected
