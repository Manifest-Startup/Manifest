"""One drafting run per idea at a time; the newest text wins (services/ideas/document_runs)."""

from unittest.mock import patch

import pytest
from app.db.database import InMemoryDatabaseClient
from app.services.ideas import document_runs as runs
from app.services.ideas import generation_jobs as jobs


class _Clock:
    def __init__(self):
        self.now = 1000.0
        self.slept: list[float] = []

    def __call__(self):
        return self.now

    def sleep(self, seconds):
        self.slept.append(seconds)
        self.now += seconds


@pytest.fixture(autouse=True)
def clock(monkeypatch):
    stores = (runs._pending, runs._running, runs._last_started, runs._last_description)
    for store in stores:
        store.clear()
    fake = _Clock()
    monkeypatch.setattr(runs, "_clock", fake)
    monkeypatch.setattr(runs, "_sleep", fake.sleep)
    monkeypatch.setattr(runs, "_ai_ready", lambda: True)
    yield fake
    for store in stores:
        store.clear()


@pytest.fixture(autouse=True)
def db(monkeypatch):
    client = InMemoryDatabaseClient()
    client.table("ideas").insert({"idea_id": "idea-1", "user_id": "u1", "title": "A"}).execute()
    monkeypatch.setattr(runs, "create_database_client", lambda: client)
    monkeypatch.setattr(runs.document_generation, "create_database_client", lambda: client)
    return client


@pytest.fixture
def threads(monkeypatch):
    started = []
    monkeypatch.setattr(
        runs, "start_thread_with_current_key", lambda target, *args: started.append((target, args))
    )
    return started


def _go(threads):
    target, args = threads.pop(0)
    target(*args)


def _generator(monkeypatch, fn):
    monkeypatch.setattr(
        runs.document_generation,
        "generate_background_tasks",
        lambda description, idea_id, *, only, on_saved: fn(description, only, on_saved) or {},
    )


def _full(calls):
    def draft(description, only, on_saved):
        calls.append((description, sorted(only)))
        for kind in only:
            on_saved(kind)

    return draft


ALL = sorted(runs.KINDS)


def test_the_run_is_recorded_before_it_starts(threads, db):
    assert runs.start("idea-1", "Test idea") is True
    assert len(threads) == 1  # the thread inherits the caller's key or agent
    job = runs.latest_run(db, "idea-1")
    assert (job["status"], job["user_id"]) == ("running", "u1")


def test_nothing_starts_without_text_or_without_ai(threads, monkeypatch):
    assert runs.start("idea-1", "  ") is False
    monkeypatch.setattr(runs, "_ai_ready", lambda: False)
    assert runs.start("idea-1", "text") is False
    assert not threads
    # An AI connected later is not blocked by the earlier attempt.
    monkeypatch.setattr(runs, "_ai_ready", lambda: True)
    assert runs.start("idea-1", "text") is True


def test_saves_during_a_run_collapse_into_one_run_with_the_newest_text(threads, monkeypatch):
    calls = []
    _generator(monkeypatch, _full(calls))
    for text in ("first", "second", "third"):
        runs.start("idea-1", text)
    assert len(threads) == 1
    _go(threads)
    assert calls == [("third", ALL)]
    assert "idea-1" not in runs._running


def test_an_edit_made_mid_run_gets_its_own_follow_up_run(threads, monkeypatch, clock):
    calls = []

    def draft(description, only, on_saved):
        calls.append(description)
        if description == "first":  # the person keeps typing while this run works
            runs.start("idea-1", "newer")

    _generator(monkeypatch, draft)
    runs.start("idea-1", "first")
    _go(threads)
    assert calls == ["first", "newer"]
    assert clock.slept == [runs.GENERATION_MIN_INTERVAL_SECONDS]


def test_an_unchanged_note_is_not_drafted_again(threads, monkeypatch):
    calls = []
    _generator(monkeypatch, _full(calls))
    runs.start("idea-1", "same")
    _go(threads)
    assert runs.start("idea-1", "same") is False
    assert runs.start("idea-1", "same", redo=True) is True  # asked for by name
    _go(threads)
    assert len(calls) == 2


def test_generate_drafts_only_what_is_missing(threads, monkeypatch, db):
    db.table("ideas").update({"pitch_deck": "# Deck", "business_model_canvas": "# Canvas"}).eq(
        "idea_id", "idea-1"
    ).execute()
    calls = []
    _generator(monkeypatch, _full(calls))
    runs.start("idea-1", "note", missing_only=True)
    _go(threads)
    missing = ["product_requirements_document", "provisional_patent", "similar_ideas"]
    assert calls == [("note", missing)]
    job = runs.latest_run(db, "idea-1")
    assert job["status"] == "succeeded" and sorted(job["document_types"]) == missing


def test_a_failed_document_is_tried_once_more_then_explained(threads, monkeypatch, db, clock):
    calls = []

    def draft(description, only, on_saved):
        calls.append(sorted(only))
        for kind in only:
            if kind != "pitch_deck":
                on_saved(kind)
        return {"pitch_deck": "Your computer isn't answering."}

    _generator(monkeypatch, draft)
    runs.start("idea-1", "note")
    _go(threads)
    assert calls == [ALL, ["pitch_deck"]] and clock.slept == [runs.RETRY_AFTER_SECONDS]
    job = runs.latest_run(db, "idea-1")
    assert job["status"] == "failed" and job["error_message"] == "Your computer isn't answering."
    assert job["result"]["failed"] == ["pitch_deck"] and len(job["result"]["saved"]) == 4
    assert runs.start("idea-1", "note") is True  # the same text may be tried again


def _interrupted(db, description="note", age=600, **extra):
    """A run whose server stopped after saving the canvas."""
    from datetime import datetime, timedelta, timezone

    db.table("ideas").update({"description": description}).eq("idea_id", "idea-1").execute()
    job = jobs.create_job(
        db,
        user_id="u1",
        idea_id="idea-1",
        document_types=ALL,
        idempotency_key=runs.run_key("idea-1"),
        status="running",
    )
    old = (datetime.now(timezone.utc) - timedelta(seconds=age)).isoformat()
    saved = {"note": runs._digest("note"), "saved": ["business_model_canvas"], "failed": []}
    db.table("generation_jobs").update({"updated_at": old, "result": saved, **extra}).eq(
        "id", job["id"]
    ).execute()


def test_an_interrupted_run_carries_on_with_what_is_left(threads, monkeypatch, db):
    _interrupted(db)
    calls = []
    _generator(monkeypatch, _full(calls))
    with patch("app.services.ai.user_keys.load_user_key", return_value="sk-owner"):
        assert runs.resume_interrupted(db) == 1
        assert runs.resume_interrupted(db) == 0  # only one server takes it
    _go(threads)
    assert calls == [("note", [k for k in ALL if k != "business_model_canvas"])]
    job = runs.latest_run(db, "idea-1")
    assert job["status"] == "succeeded" and sorted(job["result"]["saved"]) == ALL


def test_an_interrupted_run_of_an_older_note_starts_over(threads, monkeypatch, db):
    _interrupted(db, description="a newer note")
    calls = []
    _generator(monkeypatch, _full(calls))
    with patch("app.services.ai.user_keys.load_user_key", return_value=None):
        runs.resume_interrupted(db)
    _go(threads)
    assert calls == [("a newer note", ALL)]


def test_a_live_run_is_left_alone_and_a_hopeless_one_ends(threads, monkeypatch, db):
    _interrupted(db, age=5)
    assert runs.resume_interrupted(db) == 0
    db.table("generation_jobs").delete().eq("idea_id", "idea-1").execute()
    _interrupted(db, attempt_count=runs.MAX_ATTEMPTS)
    assert runs.resume_interrupted(db) == 0 and not threads
    job = runs.latest_run(db, "idea-1")
    assert (job["status"], job["error_message"]) == ("failed", runs.INTERRUPTED)


def test_an_interrupted_run_waits_for_the_persons_agent(threads, monkeypatch, db):
    monkeypatch.setattr(runs, "_ai_ready", lambda: False)
    _interrupted(db, age=300)
    with patch("app.services.ai.user_keys.load_user_key", return_value=None):
        assert runs.resume_interrupted(db) == 0
        assert runs.latest_run(db, "idea-1")["status"] == "running"
        monkeypatch.setattr(runs, "GIVE_UP_SECONDS", 60)
        runs.resume_interrupted(db)
    assert runs.latest_run(db, "idea-1")["status"] == "failed"


def test_an_orphaned_queue_job_goes_back_to_the_queue(db):
    _interrupted(db, idempotency_key=None)
    assert runs.resume_interrupted(db) == 1
    job = runs.latest_run(db, "idea-1")
    assert (job["status"], job["attempt_count"]) == ("queued", 1)
