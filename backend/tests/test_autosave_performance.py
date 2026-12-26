"""Hot paths stay cheap: autosave, collaborators and search count their database reads."""

from collections import Counter
from datetime import datetime, timedelta
from unittest.mock import MagicMock, patch

import pytest
from app.db.database import InMemoryDatabaseClient
from app.graphql.schema import Mutation, Query
from app.services.ideas import document_runs as runs
from app.services.ideas.collaboration import CollaborationService


class CountingDb(InMemoryDatabaseClient):
    """The in-memory database, counting each query (one round trip on Postgres)."""

    def __init__(self):
        super().__init__()
        self.calls: Counter = Counter()

    def table(self, name):
        query = super().table(name)
        run = query.execute

        def execute():
            self.calls[(name, query._operation_name())] += 1
            return run()

        query.execute = execute
        return query

    @property
    def total(self) -> int:
        return sum(self.calls.values())


OWNER = "owner-1"
IDEA = "idea-1"


def _seed(db: CountingDb, *, recent_auto_version: bool = True) -> None:
    db._store["ideas"].append(
        {
            "idea_id": IDEA,
            "user_id": OWNER,
            "title": "Note",
            "description": "<p>first</p>",
            "pitch_deck": "deck",
            "business_model_canvas": None,
            "product_requirements_document": None,
            "provisional_patent": None,
            "similar_ideas": None,
            "required_skills": [],
            "is_published": False,
            "created_at": datetime(2026, 1, 1),
        }
    )
    if recent_auto_version:
        for number, age in ((1, 60), (2, 30)):
            _add_version(db, number, age)
    db.calls.clear()


def _add_version(db, number, age_seconds, *, kind="auto", by=OWNER, text="old") -> None:
    db._store["idea_versions"].append(
        {
            "version_id": f"v{number}",
            "idea_id": IDEA,
            "version_number": number,
            "version_kind": kind,
            "created_by": by,
            "created_at": (datetime.utcnow() - timedelta(seconds=age_seconds)).isoformat(),
            "content_hash": f"old-{number}",
            "description": text,
        }
    )


@pytest.fixture
def generation_starts(monkeypatch):
    stores = (runs._pending, runs._running, runs._last_started, runs._last_description)
    for store in stores:
        store.clear()
    starts: list[str] = []
    monkeypatch.setattr(runs, "_ai_ready", lambda: True)
    monkeypatch.setattr(runs, "create_database_client", InMemoryDatabaseClient)
    monkeypatch.setattr(runs.document_generation, "_get_idea_user_id", lambda _idea: OWNER)
    monkeypatch.setattr(
        runs, "start_thread_with_current_key", lambda target, idea_id, _record: starts.append(idea_id)
    )
    yield starts
    for store in stores:
        store.clear()


async def _save(db, text):
    info = MagicMock()
    info.context = {"request": MagicMock(headers={}), "response": MagicMock(), "db": db}
    with patch("app.graphql.resolvers.ideas.get_current_user_id", return_value=OWNER):
        return await Mutation().update_idea(info, IDEA, description=text)


@pytest.mark.asyncio
async def test_autosave_is_four_queries_and_does_not_regenerate_every_save(generation_starts):
    db = CountingDb()
    _seed(db)

    saved = await _save(db, "<p>second</p>")
    assert saved.description == "<p>second</p>"
    assert saved.pitch_deck == "deck"  # the response still carries the documents
    # Owner check, UPDATE ... RETURNING, newest versions, that version's update. No second
    # access check, no owner re-read, no SELECT * of the idea.
    assert db.total == 4, db.calls
    assert db.calls[("ideas", "select")] == 1

    for n in range(3, 8):  # keep typing
        await _save(db, f"<p>edit {n}</p>")
    assert db.total == 4 * 6
    assert len(db._store["idea_versions"]) == 2  # no new version per save
    # One generation run started; the later saves wait for it and collapse into one.
    assert generation_starts == [IDEA]
    assert runs._pending[IDEA].description == "<p>edit 7</p>"


@pytest.mark.asyncio
async def test_autosave_records_an_auto_version_from_the_saved_row(generation_starts):
    db = CountingDb()
    _seed(db, recent_auto_version=False)

    await _save(db, "<p>changed</p>")

    versions = db._store["idea_versions"]
    assert len(versions) == 1
    assert versions[0]["description"] == "<p>changed</p>"
    assert versions[0]["version_kind"] == "auto"
    # The snapshot used the UPDATE's returned row: ideas were read once (owner check).
    assert db.calls[("ideas", "select")] == 1


@pytest.mark.asyncio
async def test_the_last_save_is_always_in_the_history(generation_starts):
    db = CountingDb()
    _seed(db, recent_auto_version=False)

    for text in ("<p>one</p>", "<p>two</p>", "<p>three</p>"):
        await _save(db, text)

    # The first save stays as it was; the ones right after it share the next version.
    kept = [v["description"] for v in db._store["idea_versions"]]
    assert kept == ["<p>one</p>", "<p>three</p>"]


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "versions",
    [
        [(1, 200, {}), (2, 120, {})],  # its time window is over
        [(1, 9000, {}), (2, 30, {})],  # the first version after a pause
        [(1, 60, {}), (2, 30, {"kind": "manual"})],
        [(1, 60, {}), (2, 30, {"kind": "system"})],
        [(1, 60, {}), (2, 30, {"by": "someone-else"})],
    ],
)
async def test_a_save_never_overwrites_a_version_it_should_not(generation_starts, versions):
    db = CountingDb()
    _seed(db, recent_auto_version=False)
    for number, age, extra in versions:
        _add_version(db, number, age, **extra)

    await _save(db, "<p>new</p>")

    kept = [v["description"] for v in db._store["idea_versions"]]
    assert kept == ["old", "old", "<p>new</p>"]


@pytest.mark.asyncio
async def test_history_reads_its_authors_once_however_long_it_is():
    db = CountingDb()
    _seed(db, recent_auto_version=False)
    for number in range(1, 41):
        _add_version(db, number, 9000 - number, by=OWNER if number % 2 else "user-2")
    for uid in (OWNER, "user-2"):
        db._store["users"].append({"user_id": uid, "email": f"{uid}@example.com"})
    db.calls.clear()

    versions = await CollaborationService(db).get_versions(IDEA, OWNER)

    assert [v["version_number"] for v in versions[:2]] == [40, 39]
    assert versions[0]["creator_name"] == "user-2@example.com"
    assert db.calls[("users", "select")] == 1


@pytest.mark.asyncio
async def test_collaborators_are_read_in_four_queries_however_many_there_are():
    db = CountingDb()
    _seed(db)
    for i in range(5):
        db._store["idea_collaborators"].append(
            {
                "collaborator_id": f"c{i}",
                "idea_id": IDEA,
                "user_id": f"user-{i}",
                "role": "editor",
                "status": "accepted",
            }
        )
    for uid in [OWNER, *(f"user-{i}" for i in range(5))]:
        db._store["users"].append({"user_id": uid, "email": f"{uid}@example.com"})
    db.calls.clear()

    info = MagicMock()
    info.context = {"request": MagicMock(), "db": db}
    with patch("app.graphql.resolvers.collaboration.get_current_user_id", return_value="user-2"):
        people = await Query().idea_collaborators(info, IDEA)

    assert [p.role for p in people] == ["owner"] + ["editor"] * 5
    assert people[3].user_email == "user-2@example.com"
    # owner, viewer's access row, collaborators, one batched users read
    assert db.total == 4, db.calls


@pytest.mark.asyncio
async def test_collaborators_are_refused_to_strangers():
    db = CountingDb()
    _seed(db)
    info = MagicMock()
    info.context = {"request": MagicMock(), "db": db}
    with (
        patch("app.graphql.resolvers.collaboration.get_current_user_id", return_value="nobody"),
        pytest.raises(Exception, match="don't have access"),
    ):
        await Query().idea_collaborators(info, IDEA)


@pytest.mark.asyncio
async def test_search_reads_only_the_columns_it_ranks():
    db = MagicMock()
    builder = db.table.return_value
    for name in ("select", "eq", "neq", "order", "limit", "in_"):
        getattr(builder, name).return_value = builder
    builder.execute.return_value.data = [
        {
            "idea_id": IDEA,
            "user_id": OWNER,
            "title": "Solar boats",
            "description": "electric ferries",
            "created_at": "2026-01-01T00:00:00+00:00",
            "is_published": False,
        }
    ]
    info = MagicMock()
    info.context = {"request": MagicMock(), "db": db}
    with (
        patch("app.graphql.resolvers.search.get_current_user_id", return_value=OWNER),
        patch("app.graphql.resolvers.search._search_messages", return_value=[]),
    ):
        result = await Query().universal_search(info, "solar")

    assert [i.idea_id for i in result.my_ideas] == [IDEA]
    idea_selects = [c.args[0] for c in builder.select.call_args_list if c.args and c.args[0] != "*"]
    assert builder.select.call_args_list[0].args[0] != "*"
    assert "pitch_deck" in idea_selects[0] and "title" in idea_selects[0]
