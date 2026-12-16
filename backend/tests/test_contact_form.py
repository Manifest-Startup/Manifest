"""The contact form: one service, checked input, limited per sender."""

import pytest
from app.services.operations import contact
from tests.test_investment_service import FakeDb


def _send(db, **over):
    fields = {
        "first_name": "Ada",
        "last_name": "L",
        "email": "Ada@Example.com",
        "message": "Hello",
        "sender_key": "203.0.113.9",
    }
    contact.submit_contact(db, **{**fields, **over})


def test_a_message_is_stored_once_checked(monkeypatch):
    monkeypatch.setattr(contact.rate_limit_service, "allow", lambda *a, **k: True)
    db = FakeDb()
    _send(db)
    (row,) = db.tables["customers"]
    assert row["email"] == "ada@example.com" and row["source"] == "contact_form"
    for bad, match in (
        ({"email": "nope"}, "email"),
        ({"message": "  "}, "Write a message"),
        ({"message": "x" * 5001}, "under 5000"),
        ({"first_name": ""}, "first name"),
    ):
        with pytest.raises(contact.ContactError, match=match):
            _send(db, **bad)
    assert len(db.tables["customers"]) == 1


def test_senders_are_limited_per_hour(monkeypatch):
    keys = []
    monkeypatch.setattr(
        contact.rate_limit_service, "allow", lambda key, **k: keys.append(key) or len(keys) <= 5
    )
    db = FakeDb()
    for _ in range(5):
        _send(db)
    with pytest.raises(contact.ContactError, match="a lot of messages"):
        _send(db)
    assert keys[0] == "contact:203.0.113.9" and len(db.tables["customers"]) == 5
