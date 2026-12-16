"""Create a goal from a plan, advance it, resume it, and report on it.

``advance`` is the only thing that runs steps. It is safe to call any number of times, from
anywhere (a request, an approval, an Open Media webhook, the background sweep): every state
change is a compare-and-swap, a step that sends something uses an idempotency key, and a
completed step never runs again. All state is in the database, so a goal survives restarts
and picks up where it stopped.
"""

from __future__ import annotations

import re
from datetime import timedelta
from typing import Any

from app.services.goals import capabilities, knowledge, policy, store
from app.services.goals.capabilities import REGISTRY, Context, Outcome, StepInputError
from app.services.ideas import outreach_writing
from app.services.integrations.open_media.client import (
    OpenMediaDisabled,
    OpenMediaError,
    OpenMediaNotLinked,
    OpenMediaUnavailable,
)
from app.utils.logger import logger

MAX_STEPS = 20
MAX_ATTEMPTS = 3
RETRY_BACKOFF = (timedelta(minutes=1), timedelta(minutes=5), timedelta(minutes=30))
STALE_RUNNING = timedelta(minutes=5)
DONE = "completed"
OPEN = ("proposed", "ready")
FINISHED = ("completed", "cancelled")
# Steps that can still move on their own (or with an approval).
LIVE = ("proposed", "ready", "running", "waiting_external", "awaiting_authorization")
_KEY = re.compile(r"^[a-z][a-z0-9_]{0,59}$")


class GoalError(ValueError):
    pass


# --- creating -------------------------------------------------------------------------------


def outreach_plan(
    handle: str, message: str, *, purpose: str = "", wait_days: int = 7
) -> list[dict[str, Any]]:
    """The standard plan for "reach out to someone and hear back"."""
    return [
        {"key": "find", "capability": "contact.resolve", "input": {"handle": handle}},
        {
            "key": "draft",
            "capability": "message.prepare",
            "input": {"to": "$steps.find.handle", "body": message, "purpose": purpose},
            "depends_on": ["find"],
        },
        {
            "key": "send",
            "capability": "message.send",
            "input": {"draft": "$steps.draft"},
            "depends_on": ["draft"],
        },
        {
            "key": "reply",
            "capability": "reply.await",
            "input": {"after": "$steps.send", "days": wait_days},
            "depends_on": ["send"],
        },
        {
            "key": "learn",
            "capability": "knowledge.record",
            "input": {"reply": "$steps.reply"},
            "depends_on": ["reply"],
        },
    ]


def email_outreach_plan(
    *,
    to: str,
    subject: str,
    body: str,
    to_name: str | None = None,
    organization: str | None = None,
    why: str = "",
    evidence: list[dict[str, Any]] | None = None,
    follow_up: str | None = None,
    purpose: str = "",
    wait_days: int = 5,
    thread: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    """Email someone from the person's own mailbox and hear back: prepare, approve and send,
    wait for the reply, remember what they said. ``thread`` (in_reply_to, follow_up_of,
    follow_up_number) makes it a follow-up in the same thread."""
    return [
        {
            "key": "draft",
            "capability": "email.prepare",
            "input": {
                **(thread or {}),
                "to": to,
                "to_name": to_name,
                "organization": organization,
                "subject": subject,
                "body": body,
                "why": why,
                "evidence": evidence or [],
                "follow_up": follow_up,
                "purpose": purpose,
            },
        },
        {
            "key": "send",
            "capability": "email.send",
            "input": {"draft": "$steps.draft"},
            "depends_on": ["draft"],
        },
        {
            "key": "reply",
            "capability": "reply.await",
            "input": {"after": "$steps.send", "days": wait_days},
            "depends_on": ["send"],
        },
        {
            "key": "learn",
            "capability": "knowledge.record",
            "input": {"reply": "$steps.reply"},
            "depends_on": ["reply"],
        },
    ]


PREPARE_STEPS = ("message.prepare", "email.prepare")


def edit_draft(
    db: Any,
    user_id: str,
    goal_id: str,
    *,
    body: str | None = None,
    subject: str | None = None,
) -> dict[str, Any]:
    """Change a prepared message before it is sent. The pending approval is replaced by one for
    the new text, so a yes always covers exactly what goes out."""
    goal = _goal(db, user_id, goal_id)
    tasks = _tasks(db, goal_id)
    prepared = next(
        (
            t
            for t in tasks
            if t["capability"] in PREPARE_STEPS
            and t["status"] == DONE
            and any(
                t["step_key"] in (o.get("depends_on") or []) and o["status"] not in FINISHED
                for o in tasks
            )
        ),
        None,
    )
    if goal["status"] not in ("active", "blocked") or prepared is None:
        raise GoalError("There's no unsent message to change in this goal.")
    result = dict(prepared.get("result") or {})
    text = (body if body is not None else result.get("body") or "").strip()
    if not text:
        raise GoalError("The message can't be empty.")
    if len(text) > 20_000:
        raise GoalError("That message is too long.")
    result["body"] = text
    if prepared["capability"] == "email.prepare":
        new_subject = " ".join(
            (subject if subject is not None else result.get("subject") or "").split()
        )
        if not new_subject:
            raise GoalError("The email needs a subject.")
        result["subject"] = new_subject[:200]
        result["compose_url"] = capabilities.compose_link(result["to"], result["subject"], text)
    result["edited"] = True
    if not store.cas_update(db, store.TASKS, prepared["id"], {"status": DONE}, {"result": result}):
        raise GoalError("That message just changed. Look again and retry.")
    if result.get("open_media_draft_id"):
        try:  # keep the copy in their Open Media conversation in step (best effort)
            capabilities.messaging.update_draft(
                user_id, str(result["open_media_draft_id"]), body=text
            )
        except Exception as exc:
            logger.info(
                "goal draft not updated in Open Media",
                extra={"exception.type": type(exc).__name__, "goal_id": goal_id},
            )
    store.record_event(
        db,
        user_id,
        goal_id,
        "draft.edited",
        "You changed the message before sending.",
        {"task_id": prepared["id"]},
        dedupe_key=f"draft.edited:{prepared['id']}:{policy.scope_sha256(result)}",
    )
    # A send that was blocked (e.g. no mailbox) gets another try with the new text.
    for task in tasks:
        if prepared["step_key"] in (task.get("depends_on") or []) and task["status"] == "blocked":
            store.cas_update(
                db, store.TASKS, task["id"], {"status": "blocked"}, {"status": "ready"}
            )
    if goal["status"] == "blocked":
        store.cas_update(db, store.GOALS, goal_id, {"status": "blocked"}, {"status": "active"})
    return advance(db, user_id, goal_id)


FOLLOW_UP_AFTER = timedelta(days=3)
MAX_FOLLOW_UPS = 2


def follow_up_status(tasks: list[dict[str, Any]]) -> dict[str, Any]:
    """Whether a sent email may get a follow-up now: sent, unanswered, not already followed up,
    at least three days ago, and at most two follow-ups to anyone."""
    prepared = next((t for t in tasks if t["capability"] == "email.prepare"), None)
    send = next((t for t in tasks if t["capability"] == "email.send"), None)
    reply = next((t for t in tasks if t["capability"] == "reply.await"), None)
    sent = (send or {}).get("result") or {}
    number = int(((prepared or {}).get("result") or {}).get("follow_up_number") or 0)
    if not send or send["status"] != DONE or not sent.get("message_id"):
        return {"allowed": False, "reason": "It hasn't been sent yet."}
    if reply and reply["status"] == DONE:
        return {"allowed": False, "reason": "They already replied."}
    if reply and (reply.get("result") or {}).get("bounced"):
        return {"allowed": False, "reason": "It didn't arrive, so a follow-up wouldn't either."}
    if reply and (reply.get("result") or {}).get("followed_up_by"):
        return {"allowed": False, "reason": "You already followed up."}
    if number >= MAX_FOLLOW_UPS:
        return {"allowed": False, "reason": "That's two follow-ups already; better to stop here."}
    sent_at = store.parse_time(sent.get("sent_at"))
    if sent_at and store.now() - sent_at < FOLLOW_UP_AFTER:
        ready = sent_at + FOLLOW_UP_AFTER
        return {
            "allowed": False,
            "reason": f"Give them a few days; a follow-up is fine from {ready:%A}.",
            "after": ready.isoformat(),
        }
    return {"allowed": True, "number": number + 1}


def follow_up(db: Any, user_id: str, goal_id: str, *, body: str | None = None) -> dict[str, Any]:
    """Prepare the follow-up to an unanswered email, in the same thread, waiting for the
    person's yes like the first one. Their own words win over the drafted follow-up."""
    goal = _goal(db, user_id, goal_id)
    tasks = _tasks(db, goal_id)
    status = follow_up_status(tasks)
    if not status["allowed"]:
        raise GoalError(status["reason"])
    first = next(t for t in tasks if t["capability"] == "email.prepare")["result"]
    sent = next(t for t in tasks if t["capability"] == "email.send")["result"]
    text = (body or first.get("follow_up") or "").strip()
    if not text:
        raise GoalError("Say what the follow-up should say.")
    problems, _notes = outreach_writing.check(first["subject"], text, follow_up=True)
    if problems:
        raise GoalError(" ".join(problems))
    subject = (
        first["subject"]
        if first["subject"].lower().startswith("re:")
        else f"Re: {first['subject']}"
    )
    who = first.get("to_name") or first.get("organization") or first["to"]
    view_ = create_goal(
        db,
        user_id,
        title=f"Follow up with {who}",
        idea_id=goal.get("idea_id"),
        steps=email_outreach_plan(
            to=first["to"],
            to_name=first.get("to_name"),
            organization=first.get("organization"),
            subject=subject,
            body=outreach_writing.finish(text, outreach_writing.sender_name(db, user_id)),
            why=f"No reply to your email of {store.parse_time(sent.get('sent_at')):%B %-d}.",
            evidence=first.get("evidence") or [],
            purpose=first.get("purpose") or "",
            wait_days=7,
            thread={
                "in_reply_to": sent["message_id"],
                "follow_up_of": goal_id,
                "follow_up_number": status["number"],
            },
        ),
        desired_outcome=goal.get("desired_outcome") or "",
        source={**(goal.get("source") or {}), "follow_up_of": goal_id},
    )
    new_id = view_["goal"]["id"]
    # The new goal carries the thread on; the first one stops waiting.
    reply = next((t for t in tasks if t["capability"] == "reply.await"), None)
    if reply and reply["status"] not in FINISHED:
        store.cas_update(
            db,
            store.TASKS,
            reply["id"],
            {"status": reply["status"]},
            {
                "status": "cancelled",
                "result": {**(reply.get("result") or {}), "followed_up_by": new_id},
            },
        )
        _cancel_dependents(db, user_id, goal_id, reply["step_key"])
    if goal["status"] in ("active", "blocked"):
        store.cas_update(
            db, store.GOALS, goal_id, {"status": goal["status"]}, {"status": "cancelled"}
        )
    store.record_event(
        db, user_id, goal_id, "goal.followed_up", f"Followed up: {view_['goal']['title']}",
        {"follow_up_goal_id": new_id}, dedupe_key=f"goal.followed_up:{goal_id}",
    )  # fmt: skip
    return view(db, user_id, new_id)


def _validate_steps(steps: list[dict[str, Any]]) -> list[dict[str, Any]]:
    if not steps:
        raise GoalError("A goal needs at least one step.")
    if len(steps) > MAX_STEPS:
        raise GoalError(f"Plans can have up to {MAX_STEPS} steps.")
    seen: set[str] = set()
    clean = []
    for position, step in enumerate(steps):
        key = str(step.get("key") or "").strip()
        if not _KEY.match(key) or key in seen:
            raise GoalError(f"Step keys must be unique snake_case names ('{key}').")
        capability = REGISTRY.get(str(step.get("capability") or ""))
        if capability is None:
            raise GoalError(
                f"Unknown capability '{step.get('capability')}'. Use one of: {', '.join(REGISTRY)}."
            )
        depends = [str(d) for d in step.get("depends_on") or []]
        unknown = [d for d in depends if d not in seen]
        if unknown:
            raise GoalError(f"Step '{key}' depends on '{unknown[0]}', which must come before it.")
        data = step.get("input") if isinstance(step.get("input"), dict) else {}
        missing = [name for name in capability.required if data.get(name) in (None, "")]
        if missing:
            raise GoalError(f"Step '{key}' ({capability.name}) needs {', '.join(missing)}.")
        refs = re.findall(r"\$steps\.([a-z0-9_]+)", repr(data))
        if any(ref not in depends for ref in refs):
            raise GoalError(f"Step '{key}' uses a step it doesn't depend on.")
        seen.add(key)
        clean.append(
            {
                "step_key": key,
                "position": position,
                "title": str(step.get("title") or capability.title)[:200],
                "capability": capability.name,
                "risk_tier": capability.tier,
                "depends_on": depends,
                "input": data,
            }
        )
    return clean


def _same_goal(db: Any, user_id: str, title: str, idea_id: str | None) -> dict[str, Any] | None:
    wanted = " ".join(title.casefold().split())
    open_goals = [
        g
        for g in store.select(db, store.GOALS, user_id=user_id)
        if g["status"] in ("active", "blocked")
    ]
    for goal in open_goals:
        if " ".join(str(goal.get("title") or "").casefold().split()) == wanted and (
            goal.get("idea_id") or None
        ) == (idea_id or None):
            return goal
    return None


def create_goal(
    db: Any,
    user_id: str,
    *,
    title: str,
    steps: list[dict[str, Any]],
    desired_outcome: str = "",
    success_criteria: list[str] | None = None,
    idea_id: str | None = None,
    source: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Save a goal and its plan, then run whatever can run now. An active goal with the same
    title (and idea) is returned instead of a duplicate."""
    title = " ".join((title or "").split())[:200]
    if not title:
        raise GoalError("Name the goal.")
    existing = _same_goal(db, user_id, title, idea_id)
    if existing:
        return {**view(db, user_id, existing["id"]), "existing": True}
    rows = _validate_steps(steps)
    goal = store.insert(
        db,
        store.GOALS,
        {
            "user_id": user_id,
            "idea_id": idea_id,
            "title": title,
            "desired_outcome": (desired_outcome or "")[:2000],
            "success_criteria": {"items": [str(c)[:300] for c in success_criteria or []][:10]},
            "status": "active",
            "source": source or {},
            "version": 1,
        },
    )
    for row in rows:
        store.insert(
            db,
            store.TASKS,
            {
                **row,
                "goal_id": goal["id"],
                "user_id": user_id,
                "status": "proposed",
                "result": {},
                "verification": {},
                "attempts": 0,
            },
        )
    store.record_event(
        db,
        user_id,
        goal["id"],
        "goal.created",
        f"Goal: {title} ({len(rows)} steps)",
        {"source": source or {}},
    )
    return advance(db, user_id, goal["id"])


# --- running --------------------------------------------------------------------------------


def _goal(db: Any, user_id: str, goal_id: str) -> dict[str, Any]:
    goal = store.one(db, store.GOALS, id=goal_id, user_id=user_id)
    if goal is None:
        raise GoalError("No such goal.")
    return goal


def _tasks(db: Any, goal_id: str) -> list[dict[str, Any]]:
    rows = store.select(db, store.TASKS, goal_id=goal_id)
    rows.sort(key=lambda r: int(r.get("position") or 0))
    return rows


def _due(task: dict[str, Any]) -> bool:
    when = store.parse_time(task.get("next_check_at"))
    return when is None or when <= store.now()


def _classify(exc: Exception) -> tuple[str, str]:
    """('blocked'|'retry'|'failed', message safe to show)."""
    if isinstance(exc, StepInputError):
        return "failed", str(exc)
    if isinstance(exc, OpenMediaNotLinked | OpenMediaDisabled):
        return "blocked", str(exc)
    if isinstance(exc, OpenMediaUnavailable) or (
        isinstance(exc, OpenMediaError)
        and (exc.status is None or exc.status >= 500 or exc.status == 429)
    ):
        return "retry", str(exc)
    if isinstance(exc, OpenMediaError):
        return "failed", str(exc)
    return "retry", "Something went wrong running this step."


def _finish(
    db: Any, user_id: str, goal: dict[str, Any], task: dict[str, Any], outcome: Outcome
) -> None:
    changes: dict[str, Any] = {
        "result": outcome.result,
        "verification": outcome.verification,
        "last_error": outcome.error,
    }
    if outcome.status == "completed":
        changes.update(status=DONE, next_check_at=None)
        event, summary = "task.completed", f"Done: {task['title']}"
    elif outcome.status == "waiting":
        after = outcome.check_after or timedelta(minutes=15)
        changes.update(status="waiting_external", next_check_at=(store.now() + after).isoformat())
        event, summary = None, ""
    elif outcome.status == "blocked":
        changes.update(status="blocked", next_check_at=None)
        event, summary = "task.blocked", f"Needs you: {outcome.error}"
    else:
        changes.update(status="failed", next_check_at=None)
        event, summary = "task.failed", f"Failed: {task['title']}: {outcome.error}"
    store.cas_update(db, store.TASKS, task["id"], {"status": "running"}, changes)
    if event:
        store.record_event(
            db,
            user_id,
            goal["id"],
            event,
            summary,
            {"task_id": task["id"], "verification": outcome.verification},
            dedupe_key=f"{event}:{task['id']}:{task.get('attempts', 0)}",
        )


def _run(db: Any, user_id: str, goal: dict[str, Any], task: dict[str, Any], steps: dict) -> bool:
    """Run one step if it may run. Returns True if the step's state changed."""
    capability = REGISTRY[task["capability"]]
    ctx = Context(db=db, user_id=user_id, goal=goal, task=task, steps=steps)
    try:
        data = capabilities.resolve_input(task.get("input") or {}, steps)
        if policy.needs_approval(capability.tier):
            scope = capability.scope(ctx, data) if capability.scope else {"task": task["id"]}
            if not policy.is_authorized(db, user_id, task["id"], scope):
                described = capability.describe(ctx, data) if capability.describe else {}
                ask = {
                    "user_id": user_id,
                    "goal_id": goal["id"],
                    "task": task,
                    "scope": scope,
                    "summary": described.get("summary", capability.title),
                    "reason": described.get("reason", goal["title"]),
                    "consequences": described.get("consequences", ""),
                }
                if policy.use_standing(db, **ask) is None:
                    policy.request(db, **ask)
            if not policy.is_authorized(db, user_id, task["id"], scope):
                if task["status"] != "awaiting_authorization":
                    store.cas_update(
                        db,
                        store.TASKS,
                        task["id"],
                        {"status": task["status"]},
                        {"status": "awaiting_authorization"},
                    )
                    return True
                return False
    except StepInputError as exc:
        claimed = store.cas_update(
            db, store.TASKS, task["id"], {"status": task["status"]}, {"status": "running"}
        )
        if claimed:
            _finish(db, user_id, goal, claimed, Outcome("failed", error=str(exc)))
        return bool(claimed)

    rechecking = task["status"] == "waiting_external"
    attempts = int(task.get("attempts") or 0) + (0 if rechecking else 1)
    claimed = store.cas_update(
        db,
        store.TASKS,
        task["id"],
        {"status": task["status"]},
        {"status": "running", "attempts": max(attempts, 1)},
    )
    if claimed is None:
        return False  # another worker took it
    try:
        outcome = capability.run(ctx, data)
    except Exception as exc:  # noqa: BLE001 — classify, record, never hide
        kind, message = _classify(exc)
        logger.warning(
            "[goals] step failed",
            extra={
                "goal.id": goal["id"],
                "task.id": task["id"],
                "exception.type": type(exc).__name__,
            },
        )
        attempts = int(claimed.get("attempts") or 1)
        if kind == "retry" and attempts < MAX_ATTEMPTS:
            store.cas_update(
                db,
                store.TASKS,
                task["id"],
                {"status": "running"},
                {
                    "status": "ready",
                    "last_error": message,
                    "next_check_at": (store.now() + RETRY_BACKOFF[attempts - 1]).isoformat(),
                },
            )
            return True
        outcome = Outcome("blocked" if kind == "blocked" else "failed", error=message)
    _finish(db, user_id, goal, claimed, outcome)
    return not (rechecking and outcome.status == "waiting")  # still waiting is not progress


def _cancel_dependents(db: Any, user_id: str, goal_id: str, task_key: str) -> None:
    tasks = _tasks(db, goal_id)
    doomed = {task_key}
    for task in tasks:  # ordered, so transitive dependents are found in one pass
        if set(task.get("depends_on") or []) & doomed and task["status"] not in FINISHED:
            doomed.add(task["step_key"])
            store.cas_update(
                db, store.TASKS, task["id"], {"status": task["status"]}, {"status": "cancelled"}
            )


def _settle(db: Any, user_id: str, goal: dict[str, Any], tasks: list[dict[str, Any]]) -> None:
    if goal["status"] != "active" or not tasks:
        return
    done = [t for t in tasks if t["status"] == DONE]
    verified = all((t.get("verification") or {}).get("verified") for t in done)
    if (
        len(done) == len(tasks)
        and verified
        and store.cas_update(
            db, store.GOALS, goal["id"], {"status": "active"}, {"status": "achieved"}
        )
    ):
        store.record_event(
            db,
            user_id,
            goal["id"],
            "outcome.verified",
            f"Achieved: {goal['title']} (every step verified)",
            dedupe_key=f"outcome.verified:{goal['id']}",
        )
        return
    if any(t["status"] in LIVE for t in tasks):
        return
    # Nothing left that can run. A blocked or failed step waits for the person (retry_step
    # reopens the goal); if every unfinished step was cancelled (a declined approval), the
    # goal is closed rather than left looking active.
    stuck = [t for t in tasks if t["status"] in ("blocked", "failed")]
    status = "blocked" if stuck else "cancelled"
    if store.cas_update(db, store.GOALS, goal["id"], {"status": "active"}, {"status": status}):
        summary = (
            f"Blocked: {stuck[0]['title']} needs you"
            if stuck
            else f"Closed: {goal['title']} (nothing left to do after the decline)"
        )
        store.record_event(
            db,
            user_id,
            goal["id"],
            "goal.blocked" if stuck else "goal.closed",
            summary,
            dedupe_key=f"goal.settled:{goal['id']}:{status}",
        )


def advance(db: Any, user_id: str, goal_id: str, *, force_check: bool = False) -> dict[str, Any]:
    """Run every step that can run now, in dependency order, then return the goal's view."""
    goal = _goal(db, user_id, goal_id)
    if goal["status"] == "active":
        checked: set[str] = set()  # each wait is checked at most once per call
        for _ in range(MAX_STEPS * 2):
            tasks = _tasks(db, goal_id)
            steps = {t["step_key"]: t for t in tasks}
            progressed = False
            for task in tasks:
                deps_done = all(
                    steps.get(d, {}).get("status") == DONE for d in task["depends_on"] or []
                )
                waiting = task["status"] == "waiting_external"
                runnable = (
                    (task["status"] in OPEN and _due(task))
                    or task["status"] == "awaiting_authorization"
                    or (waiting and task["id"] not in checked and (force_check or _due(task)))
                )
                if waiting and runnable:
                    checked.add(task["id"])
                if deps_done and runnable and _run(db, user_id, goal, task, steps):
                    progressed = True
                    break
            if not progressed:
                break
        _settle(db, user_id, goal, _tasks(db, goal_id))
    return view(db, user_id, goal_id)


def _clear_unsent_drafts(user_id: str, goal_id: str, db: Any) -> None:
    """A goal step that won't be sent leaves no draft behind in Open Media (best effort)."""
    tasks = _tasks(db, goal_id)
    for task in tasks:
        draft_id = (task.get("result") or {}).get("open_media_draft_id")
        if task.get("capability") != "message.prepare" or not draft_id:
            continue
        senders = [t for t in tasks if task["step_key"] in (t.get("depends_on") or [])]
        if any(t["status"] not in ("cancelled", "failed") for t in senders):
            continue  # still going to be sent, or already sent (the send clears it)
        try:
            capabilities.messaging.discard_draft(user_id, str(draft_id))
        except Exception as exc:
            logger.info(
                "goal draft not discarded in Open Media",
                extra={"exception.type": type(exc).__name__, "goal_id": goal_id},
            )


def decide_approval(
    db: Any, user_id: str, approval_id: str, *, approve: bool, scope_sha256: str, via: str
) -> dict[str, Any]:
    decided = policy.decide(
        db, user_id, approval_id, approve=approve, scope_sha256_seen=scope_sha256, via=via
    )
    task = store.one(db, store.TASKS, id=decided["task_id"], user_id=user_id)
    if task and not approve and task["status"] == "awaiting_authorization":
        store.cas_update(
            db,
            store.TASKS,
            task["id"],
            {"status": "awaiting_authorization"},
            {"status": "cancelled"},
        )
        _cancel_dependents(db, user_id, decided["goal_id"], task["step_key"])
        _clear_unsent_drafts(user_id, decided["goal_id"], db)
    return advance(db, user_id, decided["goal_id"])


def cancel_goal(db: Any, user_id: str, goal_id: str) -> dict[str, Any]:
    goal = _goal(db, user_id, goal_id)
    if goal["status"] in ("active", "blocked"):
        store.cas_update(
            db, store.GOALS, goal_id, {"status": goal["status"]}, {"status": "cancelled"}
        )
        for task in _tasks(db, goal_id):
            if task["status"] not in FINISHED and task["status"] != "running":
                store.cas_update(
                    db, store.TASKS, task["id"], {"status": task["status"]}, {"status": "cancelled"}
                )
        for approval in store.select(db, store.APPROVALS, goal_id=goal_id, status="pending"):
            store.cas_update(
                db, store.APPROVALS, approval["id"], {"status": "pending"}, {"status": "superseded"}
            )
        store.record_event(db, user_id, goal_id, "goal.cancelled", f"Cancelled: {goal['title']}")
        _clear_unsent_drafts(user_id, goal_id, db)
    return view(db, user_id, goal_id)


def retry_step(db: Any, user_id: str, goal_id: str, step_key: str) -> dict[str, Any]:
    """The person fixed what blocked a step (linked Open Media, waited longer): try it again."""
    goal = _goal(db, user_id, goal_id)
    if goal["status"] == "blocked":
        store.cas_update(db, store.GOALS, goal_id, {"status": "blocked"}, {"status": "active"})
    task = next((t for t in _tasks(db, goal_id) if t["step_key"] == step_key), None)
    if task is None or task["status"] not in ("blocked", "failed"):
        raise GoalError("Only a blocked or failed step can be retried.")
    store.cas_update(
        db,
        store.TASKS,
        task["id"],
        {"status": task["status"]},
        {"status": "ready", "attempts": 0, "last_error": None, "next_check_at": None},
    )
    return advance(db, user_id, goal_id)


# What a step blocked by a missing or expired Open Media link says (today's and earlier wording).
_LINK_BLOCKS = (
    "isn't linked to this Manifest account",
    "Open Media connection expired",
    "Connect your Open Media account",
)


def _waits_on_open_media_link(error: str) -> bool:
    return any(marker in error for marker in _LINK_BLOCKS)


def resume_after_open_media_link(db: Any, user_id: str) -> int:
    """The person just linked (or reconnected) Open Media: retry every step that was waiting
    on it, so outreach carries on without anyone asking. Returns how many steps resumed."""
    resumed = 0
    for task in store.select(db, store.TASKS, user_id=user_id, status="blocked"):
        if not _waits_on_open_media_link(str(task.get("last_error") or "")):
            continue
        try:
            retry_step(db, user_id, task["goal_id"], task["step_key"])
            resumed += 1
        except Exception as exc:  # noqa: BLE001 — one goal must not stop the others
            logger.warning(
                "[goals] resume after link failed", extra={"exception.type": type(exc).__name__}
            )
    return resumed


def on_open_media_message(db: Any, conversation_id: str) -> int:
    """An Open Media message arrived: wake goals waiting on that conversation. Returns how many."""
    woken = 0
    for task in store.select(db, store.TASKS, status="waiting_external", capability="reply.await"):
        if (task.get("result") or {}).get("conversation_id") != conversation_id:
            continue
        try:
            advance(db, task["user_id"], task["goal_id"], force_check=True)
            woken += 1
        except Exception as exc:  # noqa: BLE001 — one goal must not stop the others
            logger.warning(
                "[goals] wake failed",
                extra={"goal.id": task["goal_id"], "exception.type": type(exc).__name__},
            )
    return woken


def sweep(db: Any, *, limit: int = 50) -> int:
    """Background pass: resume due waits and retries, and recover steps a crash left running."""
    stale_before = store.now() - STALE_RUNNING
    for task in store.select(db, store.TASKS, status="running"):
        updated = store.parse_time(task.get("updated_at"))
        if updated and updated < stale_before:
            # Safe to rerun: sends carry an idempotency key, reads have no side effects.
            store.cas_update(
                db, store.TASKS, task["id"], {"status": "running"}, {"status": "ready"}
            )
    goals: dict[str, str] = {}
    for status in ("waiting_external", "ready"):
        for task in store.select(db, store.TASKS, status=status):
            if _due(task) and len(goals) < limit:
                goals.setdefault(task["goal_id"], task["user_id"])
    for goal_id, user_id in goals.items():
        try:
            advance(db, user_id, goal_id)
        except Exception as exc:  # noqa: BLE001
            logger.warning(
                "[goals] sweep failed",
                extra={"goal.id": goal_id, "exception.type": type(exc).__name__},
            )
    return len(goals)


# --- reading --------------------------------------------------------------------------------


def _report(
    goal: dict[str, Any], tasks: list[dict[str, Any]], approvals: list[dict[str, Any]]
) -> dict[str, list[str]]:
    """Completed / in progress / waiting / needs you / next, only what's true right now."""
    pending = {a["task_id"]: a for a in approvals if a["status"] == "pending"}
    report: dict[str, list[str]] = {
        "completed": [],
        "in_progress": [],
        "waiting": [],
        "needs_you": [],
        "next": [],
    }
    for task in tasks:
        status = task["status"]
        if status == DONE:
            report["completed"].append(task["title"])
        elif status == "running":
            report["in_progress"].append(task["title"])
        elif status == "waiting_external":
            result = task.get("result") or {}
            who = result.get("waiting_for")
            who = (who if result.get("channel") == "email" else f"@{who}") if who else None
            report["waiting"].append(f"{task['title']}" + (f" from {who}" if who else ""))
        elif status == "awaiting_authorization" and task["id"] in pending:
            report["needs_you"].append(f"Approve or decline: {pending[task['id']]['summary']}")
        elif status in ("blocked", "failed"):
            report["needs_you"].append(f"{task['title']}: {task.get('last_error') or status}")
    nxt = next((t for t in tasks if t["status"] in OPEN), None)
    if nxt and goal["status"] == "active":
        report["next"].append(nxt["title"])
    return report


def _with_learned(
    report: dict[str, list[str]], facts: list[dict[str, Any]]
) -> dict[str, list[str]]:
    """Unconfirmed needs and questions from replies go under "needs you": they ask for a
    decision (answer, build, or say no), and Manifest never promises anything itself."""
    labels = {"needs": "says they need", "asked": "asked"}
    for fact in facts:
        if fact.get("kind") == "inferred" and fact.get("status") == "current":
            label = labels.get(fact.get("predicate") or "")
            if label:
                report["needs_you"].append(
                    f"{fact['subject_key']} {label}: \"{fact['object_value'][:120]}\" (from their reply)"
                )
    return report


def view(db: Any, user_id: str, goal_id: str) -> dict[str, Any]:
    goal = _goal(db, user_id, goal_id)
    tasks = _tasks(db, goal_id)
    approvals = store.select(db, store.APPROVALS, goal_id=goal_id, user_id=user_id)
    approvals.sort(key=lambda a: a.get("created_at") or "")
    events = store.select(db, store.EVENTS, order="created_at", goal_id=goal_id, user_id=user_id)
    for task in tasks:
        task["result"] = capabilities.fenced_reply(task.get("result") or {})
    facts = knowledge.for_goal(db, user_id, goal_id)
    return {
        "goal": goal,
        "tasks": tasks,
        "approvals": approvals,
        "events": events,
        "facts": facts,
        "report": _with_learned(_report(goal, tasks, approvals), facts),
    }


RECENTLY_ACHIEVED = timedelta(days=14)


def list_goals(db: Any, user_id: str, *, include_closed: bool = False) -> list[dict[str, Any]]:
    """Open goals, plus ones achieved in the last two weeks: an answered outreach is when the
    person most wants to see what came back."""
    goals = store.select(db, store.GOALS, user_id=user_id)
    goals.sort(key=lambda g: g.get("updated_at") or "", reverse=True)
    since = store.now() - RECENTLY_ACHIEVED

    def shown(goal: dict[str, Any]) -> bool:
        if include_closed or goal["status"] in ("active", "blocked"):
            return True
        updated = store.parse_time(goal.get("updated_at"))
        return goal["status"] == "achieved" and updated is not None and updated >= since

    return [g for g in goals if shown(g)]


def pending_approvals(db: Any, user_id: str) -> list[dict[str, Any]]:
    rows = store.select(db, store.APPROVALS, user_id=user_id, status="pending")
    return [a for a in rows if not policy._expired(a)]
