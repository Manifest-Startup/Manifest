"""Stored knowledge graphs and searching them (ADR 0034)."""

import pytest
from app.db.database import InMemoryDatabaseClient
from app.graphql.resolvers import search as search_resolver
from app.services.ideas import knowledge_index as index


@pytest.fixture
def db():
    db = InMemoryDatabaseClient()
    for iid, owner, title, note in (
        (
            "meal",
            "me",
            "NightPlate",
            "Night shift nurses skip meals. A shift schedule sets each meal.",
        ),
        ("cold", "me", "ColdBox", "Farmers lose vegetables. Solar panels cool a storage room."),
        ("theirs", "you", "Secret", "Night shift nurses need lockers."),
    ):
        db._store["ideas"].append(
            {
                "idea_id": iid,
                "user_id": owner,
                "title": title,
                "description": note,
                "created_at": f"2026-12-0{len(db._store['ideas']) + 1}T00:00:00+00:00",
                "updated_at": "2026-12-01T00:00:00+00:00",
            }
        )
    db._store["idea_qualification_sessions"].append(
        {
            "id": "s1",
            "idea_id": "cold",
            "user_id": "me",
            "initial_idea_text": "Cold rooms",
            "transcript": [{"role": "user", "content": "Cooperatives would pay monthly rent."}],
            "created_at": "2026-12-01T00:00:00+00:00",
            "updated_at": "2026-12-01T00:00:00+00:00",
        }
    )
    return db


def _find(db, query, **kwargs):
    return index.search(index.load(db, "me"), query, **kwargs)


def test_finds_the_sentence_by_stem_and_only_in_your_own_ideas(db):
    found = _find(db, "scheduling")["passages"]
    assert [p["text"] for p in found] == ["A shift schedule sets each meal."]
    assert {p["idea_id"] for p in _find(db, "night nurses")["passages"]} == {"meal"}


def test_finds_interview_answers_and_stays_in_one_idea(db):
    answer = _find(db, "who pays rent?")["passages"][0]
    assert (answer["idea_id"], answer["kind"]) == ("cold", "answer")
    assert _find(db, "rent", idea_id="meal")["passages"] == []
    assert _find(db, "rent", idea_id="theirs")["passages"] == []


def test_a_named_concept_brings_its_ideas(db):
    concepts = _find(db, "tell me about night shift work")["concepts"]
    assert concepts and all(i["idea_id"] == "meal" for c in concepts for i in c["ideas"])


def test_nothing_to_look_for_finds_nothing(db):
    assert _find(db, "the and of") == {"passages": [], "concepts": []}
    assert index.load(db, "nobody") == []


def test_only_changed_ideas_are_read_again(db, monkeypatch):
    built = []
    build = index._build
    monkeypatch.setattr(index, "_build", lambda d, u, ids: built.append(ids) or build(d, u, ids))
    first = index.load(db, "me")
    assert index.load(db, "me") == first
    db.table("ideas").update(
        {"description": "Beekeepers lose hives.", "updated_at": "2026-12-02T00:00:00+00:00"}
    ).eq("idea_id", "cold").execute()
    assert _find(db, "beekeeper")["passages"][0]["idea_id"] == "cold"
    assert [sorted(ids) for ids in built] == [["cold", "meal"], ["cold"]]


def test_works_without_the_table(db, monkeypatch):
    real = db.table

    def table(name):
        if name == index.TABLE:
            raise RuntimeError("relation does not exist")
        return real(name)

    monkeypatch.setattr(db, "table", table)
    assert _find(db, "scheduling")["passages"]


def test_universal_search_adds_ideas_keywords_missed(db):
    ideas = [i for i in db._store["ideas"] if i["user_id"] == "me"]
    words = search_resolver._search_own_words(db, "me", "scheduling")
    assert search_resolver._search_idea_records(ideas, "scheduling", 5) == []
    added = search_resolver._add_own_words([], ideas, words, 5)
    assert [(a["idea_id"], a["matched_in"]) for a in added] == [("meal", "Description")]
    assert search_resolver._add_own_words(added, ideas, words, 5) == added
