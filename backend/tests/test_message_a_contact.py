"""New message: the person's own Open Media contacts, written to by hand; agents keep the list."""

from __future__ import annotations

import jwt
import pytest
from app.auth import current_user
from app.auth.current_user import VOICE_USER_AGENT, accept_api_key, made_by_hand
from app.services.goals import consent
from app.services.integrations.open_media import mail, messaging
from app.services.integrations.open_media.client import OpenMediaError
from starlette.requests import Request

from tests.test_open_media_resolvers import run


def request(kind=None, agent="Mozilla/5.0"):
    claims = {"sub": "u1", **({"kind": kind} if kind else {})}
    token = jwt.encode(claims, current_user.SESSION_SECRET, algorithm="HS256")
    headers = [(b"authorization", f"Bearer {token}".encode()), (b"user-agent", agent.encode())]
    return Request({"type": "http", "headers": headers, "method": "POST", "path": "/graphql"})


def test_only_the_persons_own_app_counts_as_by_hand(monkeypatch):
    assert made_by_hand(request())
    assert not made_by_hand(request("agent"))
    assert not made_by_hand(request("cli"))
    assert not made_by_hand(request(agent=VOICE_USER_AGENT))  # voice borrows their session
    monkeypatch.setattr(current_user, "_user_disabled", lambda *a: False)
    with_key = request()
    assert accept_api_key(with_key, "u1", ["account.write"])
    assert not made_by_hand(with_key)
    assert not made_by_hand(None)


@pytest.mark.parametrize("by_hand", [True, False])
def test_a_person_can_write_to_anyone_but_an_agent_only_to_the_list(monkeypatch, by_hand):
    started = []

    def refuse(db, user_id, handle):
        raise consent.ConsentError(consent.not_allowed(handle))

    def start(user_id, *, handle, context=None):
        started.append(handle)
        return {"id": "c1", "other": {"id": "om-ada", "handle": handle}, "context": {}}

    monkeypatch.setattr("app.graphql.resolvers.messaging.made_by_hand", lambda _: by_hand)
    monkeypatch.setattr(consent, "require", refuse)
    monkeypatch.setattr(messaging, "start_conversation", start)
    result = run('mutation { messagePerson(handle: "@ada") { conversationId } }')
    if by_hand:
        assert not result.errors and result.data["messagePerson"]["conversationId"] == "c1"
        assert started == ["ada"]
    else:
        assert "isn't on your contact list" in result.errors[0].message and started == []


class FakeClient:
    def __init__(self, cards, matches=None):
        self.cards, self.matches, self.looked_up = cards, matches, None

    def connected(self, user_id, method, path, **kwargs):
        if path == "/contacts":
            return {"data": self.cards}
        self.looked_up = kwargs["json"]
        if self.matches is None:
            raise OpenMediaError("Too many contact lookups", status=429)
        return {"data": self.matches}


CARDS = [
    {"name": "Me", "self": True, "handles": [{"network": "open_media", "handle": "me"}]},
    {"name": "Zoe", "links": [{"ref": {"kind": "open_media", "handle": "Zoe"}}]},
    {"name": "Ada", "handles": [{"network": "open_media", "handle": "@ada"}]},
    {"name": "Ada again", "handles": [{"network": "open_media", "handle": "ada"}]},
    {"name": "Grace", "emails": ["Grace@Example.com"], "phones": []},
    {"name": "Lin", "emails": ["lin@example.com"]},
    {"name": "Phone only", "phones": ["+15550001234"]},
]


def test_contacts_say_how_each_person_is_reached(monkeypatch):
    client = FakeClient(CARDS, [{"kind": "email", "value": "grace@example.com", "handle": "grace"}])
    monkeypatch.setattr(messaging, "get_client", lambda: client)
    result = run("{ openMediaContacts { name handle email } }")
    assert not result.errors
    assert result.data["openMediaContacts"] == [
        {"name": "Ada", "handle": "ada", "email": None},
        {"name": "Grace", "handle": "grace", "email": "Grace@Example.com"},
        {"name": "Lin", "handle": None, "email": "lin@example.com"},
        {"name": "Phone only", "handle": None, "email": None},
        {"name": "Zoe", "handle": "zoe", "email": None},
    ]
    # Only cards without a known account are looked up.
    assert client.looked_up == {
        "emails": ["Grace@Example.com", "lin@example.com"],
        "phones": ["+15550001234"],
    }


def test_contacts_still_show_when_the_lookup_is_refused(monkeypatch):
    monkeypatch.setattr(messaging, "get_client", lambda: FakeClient(CARDS))
    people = {p["name"]: p["handle"] for p in messaging.contacts("u1")}
    assert people == {"Ada": "ada", "Grace": None, "Lin": None, "Phone only": None, "Zoe": "zoe"}


EMAIL = """mutation { emailPerson(email: "lin@example.com", name: "Lin", subject: "Hello",
  content: "Are you free on Friday?", clientId: "6f0b1f6e-3c1e-4c8e-9a53-6a4f3c0f7e11") }"""


def test_a_new_email_goes_from_the_persons_mailbox_only_by_hand(monkeypatch):
    sent = []
    monkeypatch.setattr(mail, "sending_mailbox", lambda uid: {"id": "box"})
    monkeypatch.setattr(mail, "send", lambda uid, **kw: sent.append(kw))
    monkeypatch.setattr("app.graphql.resolvers.messaging.made_by_hand", lambda _: False)
    assert "create_goal" in run(EMAIL).errors[0].message and sent == []

    monkeypatch.setattr("app.graphql.resolvers.messaging.made_by_hand", lambda _: True)
    result = run(EMAIL)
    assert not result.errors and result.data["emailPerson"] is True
    assert (sent[0]["to"], sent[0]["mailbox_id"], sent[0]["to_name"]) == (
        "lin@example.com",
        "box",
        "Lin",
    )

    monkeypatch.setattr(mail, "sending_mailbox", lambda uid: None)
    assert "Connect a mailbox" in run(EMAIL).errors[0].message
