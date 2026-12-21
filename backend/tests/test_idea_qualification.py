"""Tests for the idea guide (idea-qualification conversations).

What matters:
  - every guide message comes from the model; there is no canned question
  - when the model can't answer, nothing is saved and no turn is used
  - a score is only given by the model, and only with enough known fields
  - live research the guide asks for feeds its reply and is kept in the transcript
  - lasting facts are written to Markdown memory, founder facts to General
  - a conversation can belong to an idea the person can edit
"""

from __future__ import annotations

import asyncio
from unittest.mock import MagicMock

import pytest

from app.db.database import InMemoryDatabaseClient
from app.services.ai import idea_qualification as qs
from app.services.memory import store

FULL_FIELDS = {
    "user_seriousness": 9,
    "user_domain_knowledge": 8,
    "user_goals": "Validate the market and find product-market fit.",
    "user_execution_ability": 7,
    "idea_market_need": 7,
    "idea_target_customer": "People who want to keep their network across platforms.",
}


@pytest.fixture
def db():
    return InMemoryDatabaseClient()


def _layer(*replies):
    layer = MagicMock()
    layer.is_available.return_value = True
    layer.generate_structured_response.side_effect = list(replies)
    return layer


def _reply(message="What would make this a must-have for you?", **extra):
    return {"message": message, "decision": "continue", **extra}


def _start(db, layer=None, **kwargs):
    layer = layer or _layer(_reply("Picture every creator owning their audience. Who first?"))
    return qs.start_session(
        db=db, ai_layer=layer, user_id="u1", initial_idea_text="Data export hub", **kwargs
    )


def test_opening_message_is_written_by_the_model(db):
    layer = _layer(_reply("Picture every creator owning their audience. Who first?"))
    row = _start(db, layer)
    assert row["status"] == "in_progress"
    assert row["turn_count"] == 0
    assert row["next_question"].startswith("Picture every creator")
    assert [m["role"] for m in row["transcript"]] == ["assistant"]
    assert not hasattr(qs, "OPENING_QUESTION")
    prompt = layer.generate_structured_response.call_args[0][0][1]["content"]
    assert "Data export hub" in prompt
    assert "hasn't started" in prompt


def test_start_without_a_key_saves_nothing(db):
    layer = MagicMock()
    layer.is_available.return_value = False
    with pytest.raises(qs.GuideUnavailableError, match="OpenAI API key"):
        _start(db, layer)
    assert qs.list_sessions(db=db, user_id="u1") == []


def test_start_rejects_empty_idea(db):
    with pytest.raises(qs.QualificationError):
        qs.start_session(db=db, ai_layer=_layer(), user_id="u1", initial_idea_text="  ")


def test_reply_fills_and_refines_fields(db):
    session = _start(db)
    layer = _layer(
        _reply(fields={"user_budget": "Don't know yet", "user_seriousness": 8}),
        _reply(fields={"user_budget": "$5k of savings", "user_goals": None}),
    )
    qs.continue_session(
        db=db, ai_layer=layer, session_id=session["id"], user_id="u1", user_message="hmm"
    )
    after = qs.continue_session(
        db=db, ai_layer=layer, session_id=session["id"], user_id="u1", user_message="$5k"
    )
    assert after["user_budget"] == "$5k of savings"
    assert after["user_seriousness"] == 8
    assert after["turn_count"] == 2
    assert [m["role"] for m in after["transcript"]] == ["assistant", "user", "assistant"] + [
        "user",
        "assistant",
    ]


@pytest.mark.parametrize(
    "failure",
    [
        Exception("provider down"),
        {"decision": "continue"},  # no message
        "not json",
    ],
)
def test_failed_turn_saves_nothing_and_uses_no_turn(db, failure):
    session = _start(db)
    layer = MagicMock()
    layer.is_available.return_value = True
    if isinstance(failure, Exception):
        layer.generate_structured_response.side_effect = failure
    else:
        layer.generate_structured_response.return_value = failure
    with pytest.raises(qs.GuideUnavailableError):
        qs.continue_session(
            db=db, ai_layer=layer, session_id=session["id"], user_id="u1", user_message="hi"
        )
    stored = qs.get_session(db=db, session_id=session["id"], user_id="u1")
    assert stored["turn_count"] == 0
    assert len(stored["transcript"]) == 1


def test_complete_needs_a_model_score_and_enough_fields(db):
    session = _start(db)
    thin = _reply("Here's my read.", decision="complete", qualification_score=70,
                  fields={"user_goals": "Learn"})  # fmt: skip
    layer = _layer(thin)
    still = qs.continue_session(
        db=db, ai_layer=layer, session_id=session["id"], user_id="u1", user_message="done?"
    )
    assert still["status"] == "in_progress"
    assert still["qualification_score"] is None

    full = _reply("Strong fit. Next: talk to 10 creators.", decision="complete",
                  qualification_score=76, qualification_explanation="Real need, early fit.",
                  fields=FULL_FIELDS)  # fmt: skip
    done = qs.continue_session(
        db=db, ai_layer=_layer(full), session_id=session["id"], user_id="u1", user_message="go"
    )
    assert done["status"] == "complete"
    assert done["qualification_score"] == 76
    assert done["next_question"] is None
    assert done["transcript"][-1]["content"].startswith("Strong fit")


def test_no_score_without_the_model(db):
    session = _start(db)
    layer = _layer(_reply(decision="complete", fields=FULL_FIELDS))  # no score given
    result = qs.continue_session(
        db=db, ai_layer=layer, session_id=session["id"], user_id="u1", user_message="x"
    )
    assert result["status"] == "in_progress"
    assert result["qualification_score"] is None
    assert not hasattr(qs, "_fallback_score")


def test_turn_ceiling_refuses_instead_of_scoring(db):
    session = _start(db)
    db.table(qs.TABLE).update({"turn_count": qs.MAX_TURNS}).eq("id", session["id"]).execute()
    with pytest.raises(qs.QualificationError, match="Start a new one"):
        qs.continue_session(
            db=db, ai_layer=_layer(), session_id=session["id"], user_id="u1", user_message="x"
        )


def test_research_feeds_the_reply_and_is_kept(db):
    session = _start(db)
    layer = _layer(
        _reply("checking", research_queries=["data portability tools market size 2026"]),
        _reply("Takeout covers Google only; nobody schedules exports across platforms."),
    )
    layer.perform_web_search_json.return_value = {
        "data": {"takeaways": ["Google Takeout is Google-only"]},
        "sources": ["https://example.com/a"],
    }
    after = qs.continue_session(
        db=db, ai_layer=layer, session_id=session["id"], user_id="u1", user_message="who else?"
    )
    layer.perform_web_search_json.assert_called_once()
    second_prompt = layer.generate_structured_response.call_args_list[1][0][0][1]["content"]
    assert "Google Takeout is Google-only" in second_prompt
    assert "Research for this turn is done" in second_prompt
    last = after["transcript"][-1]
    assert last["content"].startswith("Takeout covers")
    assert last["research"][0]["sources"] == ["https://example.com/a"]


def test_failed_research_is_noted_not_hidden(db):
    session = _start(db)
    layer = _layer(_reply(research_queries=["q"]), _reply("I couldn't verify the size yet."))
    layer.perform_web_search_json.side_effect = Exception("search down")
    after = qs.continue_session(
        db=db, ai_layer=layer, session_id=session["id"], user_id="u1", user_message="size?"
    )
    assert "not checked" in after["transcript"][-1]["research"][0]["findings"]


def test_memories_are_written_and_recalled(db):
    db.table("ideas").insert({"idea_id": "i1", "title": "Data Export Hub"}).execute()
    layer = _layer(
        _reply(
            memories=[
                {
                    "text": "Prefers short, direct answers.",
                    "kind": "preference",
                    "about": "founder",
                },
                {"text": "First users are people worried about shadow bans.", "about": "idea"},
            ]
        )
    )
    session = _start(db, layer, idea={"idea_id": "i1", "title": "Data Export Hub"})
    memories = {m["text"]: m for m in store.all_memories(db, "u1")}
    assert memories["Prefers short, direct answers."]["idea_id"] is None
    assert memories["Prefers short, direct answers."]["source"] == qs.MEMORY_SOURCE
    assert memories["First users are people worried about shadow bans."]["idea_id"] == "i1"

    nxt = _layer(_reply())
    qs.continue_session(
        db=db, ai_layer=nxt, session_id=session["id"], user_id="u1", user_message="ok"
    )
    prompt = nxt.generate_structured_response.call_args[0][0][1]["content"]
    assert "Prefers short, direct answers." in prompt


def test_session_belongs_to_its_owner(db):
    session = _start(db)
    assert qs.get_session(db=db, session_id=session["id"], user_id="someone-else") is None
    with pytest.raises(qs.QualificationError):
        qs.continue_session(
            db=db, ai_layer=_layer(_reply()), session_id=session["id"],
            user_id="someone-else", user_message="hi",
        )  # fmt: skip


def test_start_from_an_idea_links_it(db):
    idea = {"idea_id": "i1", "title": "Data Export Hub", "description": "Own your data."}
    layer = _layer(_reply())
    row = qs.start_session(db=db, ai_layer=layer, user_id="u1", idea=idea)
    assert row["idea_id"] == "i1"
    assert row["initial_idea_text"] == "Data Export Hub\n\nOwn your data."


def test_link_session_is_idempotent(db):
    session = _start(db)
    idea = {"idea_id": "i1", "title": "Data Export Hub"}
    linked = qs.link_session(db=db, session_id=session["id"], user_id="u1", idea=idea)
    again = qs.link_session(db=db, session_id=session["id"], user_id="u1", idea=idea)
    assert linked["idea_id"] == again["idea_id"] == "i1"
    with pytest.raises(qs.QualificationError):
        qs.link_session(db=db, session_id=session["id"], user_id="other", idea=idea)


def test_editable_idea_requires_edit_rights(db, monkeypatch):
    from app.services.ideas import collaboration

    db.table("ideas").insert({"idea_id": "i1", "title": "T", "description": "D"}).execute()

    async def role(self, idea_id, user_id):
        return {"owner-1": "owner", "viewer-1": "viewer"}.get(user_id)

    monkeypatch.setattr(collaboration.CollaborationService, "get_user_role", role)
    assert asyncio.run(qs.editable_idea(db, "owner-1", "i1"))["title"] == "T"
    for user in ("viewer-1", "stranger"):
        with pytest.raises(qs.QualificationError):
            asyncio.run(qs.editable_idea(db, user, "i1"))


# ---- the calling agent writes the guide's replies (no OpenAI key) -------------------------


def _no_key_layer():
    layer = MagicMock()
    layer.is_available.return_value = False
    return layer


def test_agent_written_opening_needs_no_key(db):
    layer = _no_key_layer()
    row = qs.start_session(
        db=db,
        ai_layer=layer,
        user_id="u1",
        initial_idea_text="Data export hub",
        guide_reply={"message": "Own your audience everywhere. Who loses most today?"},
    )
    assert row["next_question"].startswith("Own your audience")
    assert row["transcript"][0]["written_by"] == "agent"
    layer.generate_structured_response.assert_not_called()


def test_agent_written_reply_keeps_research_fields_and_memories(db):
    session = _start(db)
    reply = {
        "message": "Takeout is Google-only; nobody schedules exports across platforms.",
        "fields": {"idea_competition": "Per-platform exports only", "user_seriousness": 8},
        "research": [{"query": "data export tools", "findings": ["Takeout"], "sources": ["u"]}],
        "memories": [
            {"text": "Prefers concrete numbers.", "kind": "preference", "about": "founder"}
        ],
    }
    after = qs.continue_session(
        db=db, ai_layer=_no_key_layer(), session_id=session["id"], user_id="u1",
        user_message="who else does this?", guide_reply=reply,
    )  # fmt: skip
    assert after["idea_competition"] == "Per-platform exports only"
    assert after["turn_count"] == 1
    assert after["transcript"][-1]["research"][0]["query"] == "data export tools"
    assert any(m["text"] == "Prefers concrete numbers." for m in store.all_memories(db, "u1"))


def test_agent_reply_follows_the_same_scoring_rules(db):
    session = _start(db)
    thin = {"message": "My read.", "decision": "complete", "qualification_score": 90}
    after = qs.continue_session(
        db=db, ai_layer=_no_key_layer(), session_id=session["id"], user_id="u1",
        user_message="score it", guide_reply=thin,
    )  # fmt: skip
    assert after["status"] == "in_progress"
    assert after["qualification_score"] is None


def test_agent_reply_needs_a_message(db):
    session = _start(db)
    with pytest.raises(qs.QualificationError, match="message is required"):
        qs.continue_session(
            db=db, ai_layer=_no_key_layer(), session_id=session["id"], user_id="u1",
            user_message="hi", guide_reply={"fields": {}},
        )  # fmt: skip
    assert qs.get_session(db=db, session_id=session["id"], user_id="u1")["turn_count"] == 0


def test_brief_gives_the_agent_everything_and_saves_nothing(db):
    session = _start(db)
    brief = qs.guide_brief(db, "u1", session_id=session["id"], user_message="Who pays?")
    assert "idea guide" in brief["instructions"]
    assert "FOUNDER: Who pays?" in brief["context"]
    assert "Use your own web search" in brief["context"]
    assert '"message"' in brief["reply_format"] and "research_queries" not in brief["reply_format"]
    assert qs.get_session(db=db, session_id=session["id"], user_id="u1")["turn_count"] == 0

    opening = qs.guide_brief(db, "u1", initial_idea_text="Data export hub")
    assert "hasn't started" in opening["context"]
    assert len(qs.list_sessions(db=db, user_id="u1")) == 1  # the briefs saved nothing
