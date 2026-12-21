"""Direct messages only to the person's own contact list (Claude directory policy: no outreach
to private people by text or chat without their prior consent).

Open Media is faked; what's under test is the rule: a person is reachable only when the
person put them on their list as a customer or as having agreed to hear from them, or when
they already wrote first. A reply, a correction or a found handle can't add anyone, and
standing approvals and every send path check the same list."""

from __future__ import annotations

import pytest
from app.db.database import InMemoryDatabaseClient
from app.services.goals import capabilities, consent, engine, knowledge, policy

USER = "11111111-1111-1111-1111-111111111111"
ME = "om-me"


class FakeOpenMedia:
    def __init__(self) -> None:
        self.profiles = {
            h: {"id": f"om-{h}", "handle": h, "display_name": h.title()}
            for h in ("ana", "zed", "kim")
        }
        self.conversations: list[dict] = []
        self.messages: list[dict] = []
        self.started: list[str] = []

    def public(self, path, params=None):
        from app.services.integrations.open_media.client import OpenMediaError

        handle = path.rsplit("/", 1)[-1]
        if handle not in self.profiles:
            raise OpenMediaError("Not found", status=404)
        return {"data": self.profiles[handle]}

    def list_conversations(self, user_id, *, app_only=True):
        return self.conversations

    def list_messages(self, user_id, conversation_id, *, limit=100, before=None):
        return [m for m in self.messages if m["conversation_id"] == conversation_id]

    def start_conversation(self, user_id, *, handle, context=None):
        self.started.append(handle)
        return {"id": f"conv-{handle}"}

    def send_message(self, user_id, conversation_id, *, body, client_id=None):
        return {"id": "m1", "conversation_id": conversation_id, "sender_id": ME, "body": body}

    def save_draft(self, *a, **k):
        return {"id": "d1"}

    def discard_draft(self, *a, **k):
        return None


@pytest.fixture
def db():
    return InMemoryDatabaseClient()


@pytest.fixture
def om(monkeypatch):
    fake = FakeOpenMedia()
    monkeypatch.setattr(capabilities, "get_client", lambda: fake)
    for name in (
        "list_conversations",
        "list_messages",
        "start_conversation",
        "send_message",
        "save_draft",
        "discard_draft",
    ):
        monkeypatch.setattr(capabilities.messaging, name, getattr(fake, name))
    monkeypatch.setattr(capabilities.identity, "om_user_id_for", lambda uid: ME)
    return fake


def _plan(handle):
    return engine.outreach_plan(handle, "Hi, could we talk about how you handle this today?")


def test_a_stranger_is_never_messaged(db, om):
    view = engine.create_goal(db, USER, title="Reach Zed", steps=_plan("zed"))
    assert {t["step_key"]: t["status"] for t in view["tasks"]}["find"] == "blocked"
    assert "isn't on your contact list" in view["report"]["needs_you"][0]
    assert om.started == [] and engine.pending_approvals(db, USER) == []


def test_a_customer_on_the_list_gets_the_usual_approval(db, om):
    consent.add(db, USER, "@Ana", basis="customer", note="bought the pilot in May")
    view = engine.create_goal(db, USER, title="Reach Ana", steps=_plan("ana"))
    assert engine.pending_approvals(db, USER)  # still asks before sending
    assert {t["step_key"]: t["status"] for t in view["tasks"]}["find"] == "completed"
    assert consent.contacts(db, USER) == [
        {
            "handle": "ana",
            "basis": "customer",
            "note": "bought the pilot in May",
            "added_at": consent.contacts(db, USER)[0]["added_at"],
        }
    ]


def test_someone_who_wrote_first_can_be_answered(db, om):
    om.conversations = [{"id": "conv-kim", "kind": "direct", "other": {"handle": "kim"}}]
    om.messages = [{"conversation_id": "conv-kim", "sender_id": "om-kim", "body": "Hi!"}]
    assert consent.may_message(db, USER, "kim")
    # A conversation only the person wrote in is not consent.
    om.messages = [{"conversation_id": "conv-kim", "sender_id": ME, "body": "Hello?"}]
    assert not consent.may_message(db, USER, "kim")


def test_removing_someone_stops_new_messages_and_keeps_history(db, om):
    consent.add(db, USER, "ana", basis="opted_in")
    assert consent.remove(db, USER, "ana") is True
    assert consent.contacts(db, USER) == [] and not consent.on_list(db, USER, "ana")
    history = knowledge.facts_about(db, USER, "person", "ana", include_history=True)
    assert [f["object_value"] for f in history] == ["opted_in", "removed"]
    assert consent.remove(db, USER, "ana") is False


def test_send_checks_again_when_a_plan_skips_the_lookup(db, om):
    steps = [
        {
            "key": "draft",
            "capability": "message.prepare",
            "input": {"to": "zed", "body": "Hi Zed, quick question about your process."},
        },
        {
            "key": "send",
            "capability": "message.send",
            "input": {"draft": "$steps.draft"},
            "depends_on": ["draft"],
        },
    ]
    view = engine.create_goal(db, USER, title="Zed", steps=steps)
    pending = engine.pending_approvals(db, USER)
    assert pending  # the person is asked as usual, but even a yes can't reach a stranger
    view = engine.decide_approval(
        db,
        USER,
        pending[0]["id"],
        approve=True,
        scope_sha256=pending[0]["scope_sha256"],
        via="test",
    )
    send = next(t for t in view["tasks"] if t["step_key"] == "send")
    assert send["status"] == "blocked" and om.started == []


@pytest.mark.parametrize(
    "write",
    [
        lambda db: knowledge.correct(
            db,
            USER,
            subject_type="person",
            subject_key="zed",
            predicate="outreach_consent",
            value="customer",
        ),
        lambda db: consent.add(db, USER, "zed", basis="friend of a friend"),
        lambda db: consent.add(db, USER, "two words", basis="customer"),
    ],
)
def test_only_the_list_itself_can_add_someone(db, om, write):
    with pytest.raises(ValueError):
        write(db)
    assert not consent.on_list(db, USER, "zed")


def test_a_fact_from_a_reply_is_not_consent(db, om):
    knowledge.record(
        db,
        USER,
        subject_type="person",
        subject_key="zed",
        predicate="outreach_consent",
        value="customer",
        kind="external_claim",
        source_type="open_media_reply",
        source_ref="conv-zed",
        extraction="model",
    )
    assert not consent.on_list(db, USER, "zed")


def test_standing_approvals_cover_only_people_on_the_list(db, om):
    with pytest.raises(policy.ApprovalError, match="not on your contact list"):
        policy.grant(db, USER, action="message.send", recipients=["zed"], max_per_week=2, days=7)
    consent.add(db, USER, "zed", basis="opted_in")
    row = policy.grant(db, USER, action="message.send", recipients=["zed"], max_per_week=2, days=7)
    assert row["recipients"] == ["zed"]
