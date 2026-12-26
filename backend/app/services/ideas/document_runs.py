"""Drafting an idea's documents, so that what is drafted stays drafted.

One owner for every run the app starts: a note edit, Generate, a restored version.

- **Kept as it goes.** Each document is saved the moment it is written
  (:func:`document_generation.generate_background_tasks`), never all together at the end.
- **Survives a restart.** Each run is a ``generation_jobs`` row with a heartbeat. When a server
  stops halfway, :func:`resume_interrupted` picks the run up and drafts only what is missing.
- **Never redone for the same note.** Generate drafts the documents that are missing; a saved
  one is replaced only when the note changes.
- **Honest.** The row says what is saved, what failed and why, so the app shows drafting, the
  document or the reason, also after a reload.

One run per idea at a time. Autosave fires every few seconds while someone types, so a run starts
at most once per ``GENERATION_MIN_INTERVAL_SECONDS``: the first save starts at once, later saves
collapse into one follow-up run with the newest text.
"""

from __future__ import annotations

import hashlib
import threading
import time
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any

from app.db.database import create_database_client
from app.services.ai.credentials import (
    ai_user_id,
    start_thread_with_current_key,
    use_agent_of,
    use_openai_key,
)
from app.services.documents.authored import KINDS
from app.services.documents.legacy_templates import without_template
from app.services.ideas import document_generation
from app.services.ideas import generation_jobs as jobs
from app.utils.logger import logger

GENERATION_MIN_INTERVAL_SECONDS = 60.0
RETRY_AFTER_SECONDS = 15.0
# A run without a heartbeat for this long lost its server.
STALE_SECONDS = 120.0
# How long an interrupted run waits for the person's own agent to come back.
GIVE_UP_SECONDS = 15 * 60.0
MAX_ATTEMPTS = 3
INTERRUPTED = "Drafting was interrupted. Generate it again."


@dataclass(frozen=True)
class Run:
    description: str
    missing_only: bool = False
    skip: frozenset[str] = field(default_factory=frozenset)


_lock = threading.Lock()
_pending: dict[str, Run] = {}
_running: set[str] = set()
_last_started: dict[str, float] = {}
_last_description: dict[str, str] = {}
_sleep = time.sleep
_clock = time.monotonic


def run_key(idea_id: str) -> str:
    return f"documents:{idea_id}"


def _digest(description: str) -> str:
    return hashlib.sha256(description.encode()).hexdigest()


def _ai_ready() -> bool:
    from app.services.ai.router import ai_router

    return ai_router.is_available()


def missing_documents(db: Any, idea_id: str) -> set[str]:
    """The documents this idea doesn't have (an old template counts as missing)."""
    rows = db.table("ideas").select("*").eq("idea_id", idea_id).limit(1).execute().data or [{}]
    return {k for k, kind in KINDS.items() if not without_template(k, rows[0].get(kind.column))}


def start(
    idea_id: str,
    description: str | None,
    *,
    missing_only: bool = False,
    skip: frozenset[str] = frozenset(),
    redo: bool = False,
) -> bool:
    """Draft an idea's documents in the background; False when there is nothing to start.

    ``missing_only`` (Generate) keeps every document the idea already has; ``skip`` names the
    ones a restored version brought along; ``redo`` drafts again though the note is the same.
    Call it from a worker thread: it looks up the
    person's OpenAI key.
    """
    if not description or not description.strip():
        return False
    run = Run(description, missing_only, skip)
    partial = missing_only or bool(skip)
    with _lock:
        if idea_id in _running:
            # A newer full run that is already waiting covers the missing documents too.
            if not (missing_only and idea_id in _pending):
                _pending[idea_id] = run
            return True
        if redo:
            _last_description.pop(idea_id, None)
        if not partial and description == _last_description.get(idea_id):
            return False  # nothing changed since the last run
    if not _ai_ready():
        return False
    return _launch(idea_id, run)


def _launch(idea_id: str, run: Run, job: dict[str, Any] | None = None) -> bool:
    with _lock:
        _pending[idea_id] = run
        if idea_id in _running:
            return True
        _running.add(idea_id)
    try:
        record = _Record.open(idea_id, run, job)
        start_thread_with_current_key(_drain, idea_id, record)
    except Exception:
        with _lock:
            _running.discard(idea_id)
            _pending.pop(idea_id, None)
        raise
    return True


class _Record:
    """The run's ``generation_jobs`` row. Losing it never stops the drafting itself."""

    def __init__(self, idea_id: str, job: dict[str, Any] | None) -> None:
        self.idea_id = idea_id
        self.job = job
        self.result: dict[str, Any] = dict((job or {}).get("result") or {})

    @classmethod
    def open(cls, idea_id: str, run: Run, job: dict[str, Any] | None) -> _Record:
        if job is None:
            try:
                job = jobs.create_job(
                    create_database_client(),
                    user_id=ai_user_id() or document_generation._get_idea_user_id(idea_id),
                    idea_id=idea_id,
                    document_types=[k for k in KINDS if k not in run.skip],
                    idempotency_key=run_key(idea_id),
                    status=jobs.STATUS_RUNNING,
                )
            except Exception as exc:  # noqa: BLE001
                logger.warning("[documents] run not recorded: %s", type(exc).__name__)
        return cls(idea_id, job)

    def _write(self, **updates: Any) -> None:
        if not self.job:
            return
        try:
            jobs.update_job(create_database_client(), self.job["id"], updates)
        except Exception as exc:  # noqa: BLE001
            logger.warning("[documents] run not updated: %s", type(exc).__name__)
        self._announce()

    def _announce(self) -> None:
        from app.services.shared import live_updates

        live_updates.publish(
            "generation",
            user_ids=[(self.job or {}).get("user_id")],
            idea_id=self.idea_id,
            job_id=(self.job or {}).get("id"),
        )

    def begin(self, run: Run, wanted: list[str]) -> list[str]:
        """Note what this run drafts; returns what is still to do (a resumed run has less)."""
        note = _digest(run.description)
        same = self.result.get("note") == note
        saved = [k for k in self.result.get("saved") or [] if same and k in wanted]
        self.result = {"note": note, "saved": saved, "failed": []}
        self._write(status=jobs.STATUS_RUNNING, document_types=wanted, result=self.result)
        return [k for k in wanted if k not in saved]

    def saved(self, kind: str) -> None:
        self.result = {**self.result, "saved": [*self.result.get("saved", []), kind]}
        self._write(result=self.result)

    def finish(self, failed: dict[str, str]) -> None:
        self.result = {**self.result, "failed": list(failed)}
        self._write(
            status=jobs.STATUS_FAILED if failed else jobs.STATUS_SUCCEEDED,
            result=self.result,
            error_message=next(iter(failed.values()), None),
        )

    def heartbeat(self):
        return jobs.heartbeat(create_database_client, (self.job or {}).get("id"))


def _next_run(idea_id: str) -> tuple[Run | None, float]:
    """The run to do now, or how long to wait for it; (None, 0) when there is none."""
    with _lock:
        run = _pending.get(idea_id)
        if run is None:
            return None, 0.0
        partial = run.missing_only or bool(run.skip)
        if not partial and run.description == _last_description.get(idea_id):
            _pending.pop(idea_id)
            return None, 0.0
        started = _last_started.get(idea_id)
        wait = 0.0 if started is None else started + GENERATION_MIN_INTERVAL_SECONDS - _clock()
        if wait > 0 and not run.missing_only:  # someone pressed Generate: no waiting
            return run, wait
        _pending.pop(idea_id)
        if len(_last_started) > 10_000:
            _last_started.clear()
            _last_description.clear()
        _last_started[idea_id] = _clock()
        _last_description[idea_id] = run.description
        return run, 0.0


def _drain(idea_id: str, record: _Record) -> None:
    failed: dict[str, str] = {}
    with record.heartbeat():
        while True:
            run, wait = _next_run(idea_id)
            if wait > 0:
                _sleep(wait)
                continue
            if run is not None:
                failed = _draft(idea_id, run, record)
                if failed:
                    with _lock:  # let the next save retry the same text
                        _last_description.pop(idea_id, None)
                continue
            record.finish(failed)
            with _lock:
                if idea_id not in _pending:
                    _running.discard(idea_id)
                    return


def _draft(idea_id: str, run: Run, record: _Record) -> dict[str, str]:
    """Draft one run's documents, trying the failed ones once more; returns what failed."""
    wanted = [k for k in KINDS if k not in run.skip]
    try:
        if run.missing_only:
            missing = missing_documents(create_database_client(), idea_id)
            wanted = [k for k in wanted if k in missing]
        left = record.begin(run, wanted)
        failed: dict[str, str] = {}
        for attempt in range(2):
            if not left:
                return {}
            if attempt:
                # A dropped connection or an agent that is just reconnecting.
                _sleep(RETRY_AFTER_SECONDS)
            failed = document_generation.generate_background_tasks(
                run.description, idea_id, only=left, on_saved=record.saved
            )
            left = [k for k in left if k in failed]
        return failed
    except Exception as exc:  # noqa: BLE001 — keep draining newer edits
        logger.error("[documents] generation failed for idea %s: %s", idea_id, exc)
        return {k: document_generation.reason_for(exc) for k in wanted}


def latest_run(db: Any, idea_id: str) -> dict[str, Any] | None:
    """The idea's current or most recent drafting run."""
    rows = (
        db.table(jobs.JOB_TABLE)
        .select("*")
        .eq("idea_id", idea_id)
        .order("created_at", desc=True)
        .limit(1)
        .execute()
    ).data or []
    return rows[0] if rows else None


def _age(value: Any) -> float:
    when = value if isinstance(value, datetime) else datetime.fromisoformat(str(value))
    if when.tzinfo is None:
        when = when.replace(tzinfo=timezone.utc)
    return (datetime.now(timezone.utc) - when).total_seconds()


def resume_interrupted(db: Any) -> int:
    """Carry on with work whose server stopped halfway; returns how many were picked up."""
    cutoff = (datetime.now(timezone.utc) - timedelta(seconds=STALE_SECONDS)).isoformat()
    stale = (
        db.table(jobs.JOB_TABLE)
        .select("*")
        .eq("status", jobs.STATUS_RUNNING)
        .lt("updated_at", cutoff)
        .limit(20)
        .execute()
    ).data or []
    resumed = 0
    for job in stale:
        if int(job.get("attempt_count") or 0) >= MAX_ATTEMPTS:
            jobs.mark_failed(db, job["id"], INTERRUPTED)
        elif not str(job.get("idempotency_key") or "").startswith("documents:"):
            if jobs.reclaim(db, job, cutoff, jobs.STATUS_QUEUED):  # the worker takes it from here
                jobs.notify_job_available()
                resumed += 1
        else:
            resumed += _resume(db, job, cutoff)
    return resumed


def _resume(db: Any, job: dict[str, Any], cutoff: str) -> bool:
    from app.services.ai.user_keys import load_user_key

    idea_id, user_id = str(job["idea_id"]), job.get("user_id")
    rows = db.table("ideas").select("description").eq("idea_id", idea_id).limit(1).execute().data
    description = (rows[0].get("description") if rows else "") or ""
    key = load_user_key(str(user_id)) if user_id else None
    with use_openai_key(key), use_agent_of(str(user_id) if user_id else None):
        if not description.strip() or not _ai_ready():
            if not description.strip() or _age(job["updated_at"]) > GIVE_UP_SECONDS:
                jobs.mark_failed(db, job["id"], INTERRUPTED)
            return False
        if not jobs.reclaim(db, job, cutoff, jobs.STATUS_RUNNING):
            return False  # another server got it first
        wanted = set(job.get("document_types") or KINDS)
        skip = frozenset(k for k in KINDS if k not in wanted)
        logger.info("[documents] resuming an interrupted run for idea %s", idea_id)
        return _launch(idea_id, Run(description, skip=skip), job)
