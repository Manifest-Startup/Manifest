"""The idea guide: a conversation that helps a founder think an idea through.

Owns `idea_qualification_sessions`. There is no fixed script: every message the founder sees,
the first one included, is written by the model from the idea, what Manifest remembers about the
founder, live market research and the conversation so far. The guide is positive and visionary
but grounded in evidence, looks for founder fit, and adapts its style to how the founder talks.

One turn:

1. recall the founder's memories (``Memory/`` Markdown files in their vault, ADR 0021);
2. ask the model for its reply, the fields it can now fill, lasting facts to remember, and any
   web research it wants; when it asks for research, run it and ask once more with the results;
3. save the reply and fields; write the facts to memory.

Rules that keep it honest:

- When the model can't answer (no OpenAI key, provider error, unusable reply), the turn raises
  :class:`GuideUnavailableError` and **nothing is saved**: no canned question, no turn used up.
- A session is only marked complete with a score the model gave, and only once enough of the
  13 fields are known (:data:`MIN_FIELDS_TO_SCORE`). There is no fallback score.
- A session can belong to an idea (``idea_id``); the person must be able to edit that idea.

An AI agent driving Manifest needs no OpenAI key: ``guide_brief`` gives it the guide's
instructions and context, it writes the reply with its own model, and sends it as
``guide_reply``, which goes through the same rules (``agent_paths``).

GraphQL: ``ideaGuideBrief``, ``startIdeaQualification``, ``continueIdeaQualification``,
``linkIdeaQualification``, ``ideaQualificationSession``. Prompt: ``app/prompts/idea_qualification.mcp.json``.
"""

from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from typing import Any

from app.prompts import prompt_path
from app.services.ai import cost_tracking as cost_tracking_service
from app.services.ai.credentials import MissingOpenAIKeyError
from app.services.ai.usage_tap import pop_last_usage
from app.utils.logger import logger

TABLE = "idea_qualification_sessions"
AGENT_KIND = "qualification"
MEMORY_SOURCE = "manifest-guide"

# What the guide learns about the founder and the idea, as it comes up in conversation.
QUALIFICATION_FIELDS: tuple[str, ...] = (
    "user_seriousness",
    "user_domain_knowledge",
    "user_goals",
    "user_budget",
    "user_timeline",
    "user_execution_ability",
    "idea_market_need",
    "idea_target_customer",
    "idea_feasibility",
    "idea_defensibility",
    "idea_revenue_potential",
    "idea_competition",
    "idea_risks",
)

_INT_FIELDS = frozenset(
    {
        "user_seriousness",
        "user_domain_knowledge",
        "user_execution_ability",
        "idea_market_need",
        "idea_feasibility",
        "idea_defensibility",
        "idea_revenue_potential",
    }
)

MIN_FIELDS_TO_SCORE = 6  # a verdict needs evidence, not just a finished conversation
MAX_TURNS = 40  # a ceiling that protects the founder's own OpenAI spend, not a script length
MAX_RESEARCH_QUERIES = 2
MAX_MEMORIES_PER_TURN = 3
MAX_RECALLED = 12
MAX_RESEARCH_CHARS = 6000
EDIT_ROLES = ("owner", "editor")

GUIDE_UNAVAILABLE = (
    "The idea guide couldn't reply just now, so nothing was saved. Try again in a moment."
)

_PROMPT_CACHE: dict[str, Any] | None = None


class QualificationError(Exception):
    """The conversation can't go on; the message is safe to show."""


class GuideUnavailableError(QualificationError):
    """The model didn't answer. Nothing was saved and no turn was used."""


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _load_prompt() -> dict[str, Any]:
    global _PROMPT_CACHE
    if _PROMPT_CACHE is None:
        with open(prompt_path("idea_qualification.mcp.json"), encoding="utf-8") as f:
            _PROMPT_CACHE = json.load(f)
    return _PROMPT_CACHE


# ---- small helpers -------------------------------------------------------------------------


def _filled_field_count(session: dict[str, Any]) -> int:
    return sum(1 for f in QUALIFICATION_FIELDS if session.get(f) not in (None, ""))


def _coerce_int(value: Any, low: int, high: int) -> int | None:
    try:
        n = int(value)
    except (TypeError, ValueError):
        return None
    return n if low <= n <= high else None


def _merge_fields(session: dict[str, Any], fields: Any) -> dict[str, Any]:
    """The fields the model filled or refined this turn. A founder's answers evolve ("budget:
    don't know" becomes "$5k"), so a clear new value replaces an old one; blanks never do."""
    updates: dict[str, Any] = {}
    if not isinstance(fields, dict):
        return updates
    for field in QUALIFICATION_FIELDS:
        raw = fields.get(field)
        if raw is None:
            continue
        text = str(raw).strip()[:600] or None
        value = _coerce_int(raw, 1, 10) if field in _INT_FIELDS else text
        if value is not None and value != session.get(field):
            updates[field] = value
    return updates


def _row_to_dict(row: Any) -> dict[str, Any] | None:
    if isinstance(row, list):
        return row[0] if row else None
    return row


def _normalize_row(row: dict[str, Any]) -> dict[str, Any]:
    """Ensure transcript is a list (it may come back as a JSON string from SELECT)."""
    transcript = row.get("transcript")
    if isinstance(transcript, str):
        try:
            row["transcript"] = json.loads(transcript)
        except (TypeError, ValueError):
            row["transcript"] = []
    elif transcript is None:
        row["transcript"] = []
    return row


def _render_transcript(transcript: list[dict[str, Any]]) -> str:
    turns = [t for t in transcript if t.get("role") in ("assistant", "user")]
    if not turns:
        return "(the conversation hasn't started; write your opening message)"
    label = {"assistant": "GUIDE", "user": "FOUNDER"}
    return "\n\n".join(f"{label[t['role']]}: {t.get('content', '')}" for t in turns)


def _research_so_far(transcript: list[dict[str, Any]]) -> list[dict[str, Any]]:
    notes = [note for t in transcript for note in (t.get("research") or [])]
    return notes[-6:]


def _render_research(notes: list[dict[str, Any]]) -> str:
    if not notes:
        return "(none yet)"
    text = json.dumps(notes, ensure_ascii=False, indent=1)
    return text[-MAX_RESEARCH_CHARS:]


def _render_memories(memories: list[dict[str, Any]]) -> str:
    if not memories:
        return "(nothing yet: this may be your first conversation with this founder)"
    return "\n".join(
        f"- [{m.get('kind', 'fact')}{', ' + m['idea_title'] if m.get('idea_title') else ''}] "
        f"{m.get('text', '')}"
        for m in memories
    )


# ---- the model -----------------------------------------------------------------------------


def _build_messages(
    session: dict[str, Any],
    *,
    memories: list[dict[str, Any]],
    research: list[dict[str, Any]],
    research_allowed: bool,
) -> list[dict[str, str]]:
    prompt = _load_prompt()["prompt"]
    known = {f: session.get(f) for f in QUALIFICATION_FIELDS}
    transcript = session.get("transcript") or []
    user = (
        prompt["user"]
        .replace("{{initial_idea_text}}", session.get("initial_idea_text", ""))
        .replace("{{memories}}", _render_memories(memories))
        .replace("{{research}}", _render_research(research))
        .replace("{{known_fields_json}}", json.dumps(known, indent=1))
        .replace("{{transcript_text}}", _render_transcript(transcript))
        .replace("{{turn_count}}", str(session.get("turn_count", 0)))
        .replace("{{min_fields_to_score}}", str(MIN_FIELDS_TO_SCORE))
        .replace(
            "{{research_note}}",
            "You may ask for live web research this turn."
            if research_allowed
            else "Research for this turn is done: answer now, with research_queries empty.",
        )
    )
    return [{"role": "system", "content": prompt["system"]}, {"role": "user", "content": user}]


def _ask_model(ai_layer, messages: list[dict[str, str]]) -> dict[str, Any]:
    """The model's turn, or GuideUnavailableError. A missing key keeps its own message, which
    says where to add one."""
    if ai_layer is None or not getattr(ai_layer, "is_available", lambda: False)():
        raise GuideUnavailableError(str(MissingOpenAIKeyError()))
    try:
        parsed = ai_layer.generate_structured_response(messages)
    except MissingOpenAIKeyError as exc:
        raise GuideUnavailableError(str(exc)) from exc
    except Exception as exc:
        logger.error("[qualification] model call failed: %s", exc)
        raise GuideUnavailableError(GUIDE_UNAVAILABLE) from exc
    message = (parsed.get("message") or "").strip() if isinstance(parsed, dict) else ""
    if not message:
        logger.warning("[qualification] model reply had no message: %r", parsed)
        raise GuideUnavailableError(GUIDE_UNAVAILABLE)
    parsed["message"] = message
    return parsed


def _research(ai_layer, queries: Any, costs: list, note: str) -> list[dict[str, Any]]:
    """Live web research the guide asked for. Fails open: a query that fails is noted, so the
    guide says what it couldn't check instead of guessing."""
    if not isinstance(queries, list) or not getattr(ai_layer, "perform_web_search_json", None):
        return []
    system = (
        'Reply with JSON only: {"takeaways": ["..."], "confidence": "high|medium|low"}. '
        "At most 5 takeaways, each under 240 characters, with numbers and names where known. "
        "Say when evidence is thin; never invent figures."
    )
    notes = []
    for query in [str(q).strip()[:300] for q in queries if str(q).strip()][:MAX_RESEARCH_QUERIES]:
        try:
            result = ai_layer.perform_web_search_json(query, system_prompt=system)
            _take_usage(costs, f"{note} research")
            data = result.get("data")
            notes.append(
                {
                    "query": query,
                    "findings": data if isinstance(data, dict | list) else str(data or "")[:1500],
                    "sources": [str(s) for s in (result.get("sources") or [])][:5],
                }
            )
        except Exception as exc:
            logger.warning("[qualification] research failed for %r: %s", query, exc)
            notes.append({"query": query, "findings": "Research failed; not checked."})
    return notes


def _take_usage(costs: list, note: str) -> None:
    """Collect the last model call's usage; it is logged once the session's run is known."""
    usage = pop_last_usage()
    if usage is not None:
        costs.append((note, usage))


def _log_costs(db, user_id: str, run_id: str | None, costs: list) -> None:
    for note, usage in costs:
        try:
            cost_tracking_service.log_cost_event(
                db=db,
                user_id=user_id,
                agent_kind=AGENT_KIND,
                model=usage.model or "unknown",
                input_tokens=usage.input_tokens,
                output_tokens=usage.output_tokens,
                cached_input_tokens=usage.cached_input_tokens,
                run_id=run_id,
                note=note,
            )
        except Exception as exc:
            logger.warning("[qualification] cost event log failed (continuing): %s", exc)


def _guide_turn(db, ai_layer, user_id: str, session: dict[str, Any], costs: list):
    """Run one guide turn on ``session`` (not yet saved). Returns (reply, research notes) and
    appends each model call's usage to ``costs``."""
    memories = _recall(db, user_id, session)
    earlier = _research_so_far(session.get("transcript") or [])
    note = f"guide turn {session.get('turn_count', 0)}"

    parsed = _ask_model(
        ai_layer,
        _build_messages(session, memories=memories, research=earlier, research_allowed=True),
    )
    _take_usage(costs, note)

    fresh = _research(ai_layer, parsed.get("research_queries"), costs, note)
    if fresh:
        parsed = _ask_model(
            ai_layer,
            _build_messages(
                session, memories=memories, research=earlier + fresh, research_allowed=False
            ),
        )
        _take_usage(costs, f"{note} after research")
    return parsed, fresh


# ---- memory --------------------------------------------------------------------------------


def _idea_ref(db, session: dict[str, Any]) -> dict[str, Any] | None:
    idea_id = session.get("idea_id")
    if not idea_id:
        return None
    try:
        rows = db.table("ideas").select("idea_id, title").eq("idea_id", idea_id).limit(1).execute()
        return dict(rows.data[0]) if rows.data else None
    except Exception:
        return None


def _recall(db, user_id: str, session: dict[str, Any]) -> list[dict[str, Any]]:
    """What Manifest remembers about this founder (their style included) and this idea."""
    from app.services.memory import store

    try:
        return store.recall(db, user_id, idea_id=session.get("idea_id"), limit=MAX_RECALLED)
    except Exception as exc:
        logger.warning("[qualification] recall failed (continuing): %s", exc)
        return []


def _remember(db, user_id: str, session: dict[str, Any], items: Any, conversation: str) -> None:
    """Write the lasting facts the guide picked out as Markdown memories. Facts about the
    founder (style, background, goals) go to General so every idea and agent benefits; facts
    about the idea go under the idea when the session belongs to one."""
    from app.services.memory import store

    if not isinstance(items, list):
        return
    idea = _idea_ref(db, session)
    for item in items[:MAX_MEMORIES_PER_TURN]:
        if not isinstance(item, dict) or not str(item.get("text") or "").strip():
            continue
        kind = str(item.get("kind") or "fact").lower()
        about_idea = str(item.get("about") or "idea").lower() != "founder"
        try:
            store.remember(
                db,
                user_id,
                str(item["text"]),
                idea=idea if about_idea else None,
                kind=kind if kind in store.KINDS else "fact",
                source=MEMORY_SOURCE,
                conversation=conversation,
            )
        except Exception as exc:
            logger.warning("[qualification] remember failed (continuing): %s", exc)


# ---- sessions ------------------------------------------------------------------------------


async def editable_idea(db, user_id: str, idea_id: str) -> dict[str, Any]:
    """The idea (id, title, description) when the person can edit it."""
    from app.services.ideas.collaboration import CollaborationService

    role = await CollaborationService(db).get_user_role(idea_id, user_id)
    rows = None
    if role in EDIT_ROLES:
        rows = (
            db.table("ideas")
            .select("idea_id, title, description")
            .eq("idea_id", idea_id)
            .limit(1)
            .execute()
        ).data
    if not rows:
        raise QualificationError("Idea not found or you can't edit it.")
    return dict(rows[0])


def _apply_turn(
    session: dict[str, Any], parsed: dict[str, Any], research: list, *, by_agent: bool = False
) -> None:
    session.update(_merge_fields(session, parsed.get("fields")))
    reply = {"role": "assistant", "content": parsed["message"], "ts": _now_iso()}
    if by_agent:
        reply["written_by"] = "agent"  # the calling agent's own model wrote it
    if research:
        reply["research"] = research
    session["transcript"] = [*(session.get("transcript") or []), reply]

    score = _coerce_int(parsed.get("qualification_score"), 0, 100)
    ready = _filled_field_count(session) >= MIN_FIELDS_TO_SCORE
    if parsed.get("decision") == "complete" and score is not None and ready:
        session["status"] = "complete"
        session["qualification_score"] = score
        session["qualification_explanation"] = (
            str(parsed.get("qualification_explanation") or "").strip() or None
        )
        session["next_question"] = None
    else:
        session["next_question"] = parsed["message"]


def _new_session(user_id: str, initial_idea_text: str, idea: dict[str, Any] | None) -> dict:
    text = (initial_idea_text or "").strip()
    if not text and idea:
        text = "\n\n".join(p for p in (idea.get("title"), idea.get("description")) if p).strip()
    if not text:
        raise QualificationError("Describe the idea, or pass the idea it's about.")
    now = _now_iso()
    return {
        "id": str(uuid.uuid4()),
        "user_id": user_id,
        "idea_id": (idea or {}).get("idea_id"),
        "initial_idea_text": text,
        "status": "in_progress",
        "transcript": [],
        "turn_count": 0,
        "created_at": now,
        "updated_at": now,
    }


def _with_founder_reply(db, user_id: str, session_id: str, user_message: str) -> dict:
    """The stored session with the founder's new message added (not saved yet)."""
    if not user_message or not user_message.strip():
        raise QualificationError("user_message is required")
    session = get_session(db=db, session_id=session_id, user_id=user_id)
    if session is None:
        raise QualificationError("Session not found")
    if session.get("status") != "in_progress":
        raise QualificationError(f"Session is {session.get('status')}, cannot continue")
    if int(session.get("turn_count") or 0) >= MAX_TURNS:
        raise QualificationError(
            f"This conversation has reached {MAX_TURNS} turns. Start a new one to keep going."
        )
    session["transcript"] = [
        *(session.get("transcript") or []),
        {"role": "user", "content": user_message.strip(), "ts": _now_iso()},
    ]
    session["turn_count"] = int(session.get("turn_count") or 0) + 1
    return session


def _agent_reply(guide_reply: Any) -> tuple[dict[str, Any], list]:
    """A reply the calling agent wrote with its own model, held to the same rules as Manifest's:
    a message is required, fields are coerced, a score still needs enough fields."""
    if not isinstance(guide_reply, dict):
        raise QualificationError("guideReply must be an object with at least a message.")
    message = str(guide_reply.get("message") or "").strip()
    if not message:
        raise QualificationError("guideReply.message is required: write the guide's reply.")
    research = []
    for note in (guide_reply.get("research") or [])[: MAX_RESEARCH_QUERIES * 2]:
        if isinstance(note, dict) and str(note.get("query") or "").strip():
            research.append(
                {
                    "query": str(note["query"])[:300],
                    "findings": note.get("findings")
                    if isinstance(note.get("findings"), dict | list)
                    else str(note.get("findings") or "")[:1500],
                    "sources": [str(u) for u in (note.get("sources") or [])][:5],
                }
            )
    parsed = {**guide_reply, "message": message[:8000]}
    return parsed, research


def _reply(db, ai_layer, user_id, session, guide_reply, costs) -> tuple[dict[str, Any], list]:
    if guide_reply is not None:
        return _agent_reply(guide_reply)
    return _guide_turn(db, ai_layer, user_id, session, costs)


def guide_brief(
    db,
    user_id: str,
    *,
    session_id: str | None = None,
    user_message: str | None = None,
    initial_idea_text: str = "",
    idea: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Everything an AI agent needs to write the guide's next message with its own model: the
    guide's instructions, the context (memories, research, fields, conversation) and the reply
    format for ``guideReply``. Saves nothing."""
    if session_id:
        session = (
            _with_founder_reply(db, user_id, session_id, user_message)
            if user_message
            else get_session(db=db, session_id=session_id, user_id=user_id)
        )
        if session is None:
            raise QualificationError("Session not found")
    else:
        session = _new_session(user_id, initial_idea_text, idea)
    messages = _build_messages(
        session,
        memories=_recall(db, user_id, session),
        research=_research_so_far(session.get("transcript") or []),
        research_allowed=False,
    )
    schema = _load_prompt()["output_schema"]
    reply_format = {
        "type": "object",
        "properties": {
            **{k: v for k, v in schema["properties"].items() if k != "research_queries"},
            "research": {
                "type": "array",
                "description": "What you looked up for this reply: {query, findings, sources}.",
            },
        },
        "required": schema["required"],
    }
    return {
        "instructions": messages[0]["content"],
        "context": messages[1]["content"].replace(
            "Research for this turn is done: answer now, with research_queries empty.",
            "Use your own web search when facts would change the advice, and list what you "
            "looked up in research.",
        ),
        "reply_format": json.dumps(reply_format, indent=1),
    }


def start_session(
    *,
    db,
    ai_layer,
    user_id: str,
    initial_idea_text: str = "",
    idea: dict[str, Any] | None = None,
    guide_reply: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Open a conversation about an idea with the guide's first message.

    The message is written by Manifest's model, or, with ``guide_reply``, by the calling agent's
    own model (see :func:`guide_brief`); no OpenAI key is needed then. ``idea`` (from
    :func:`editable_idea`) links the session to that idea; its title and description stand in
    for ``initial_idea_text`` when that is empty. Raises GuideUnavailableError, saving nothing,
    when Manifest's model can't answer.
    """
    session = _new_session(user_id, initial_idea_text, idea)
    costs: list = []
    try:
        parsed, research = _reply(db, ai_layer, user_id, session, guide_reply, costs)
    except GuideUnavailableError:
        _log_costs(db, user_id, None, costs)  # bill calls that ran before the failure
        raise
    _apply_turn(session, parsed, research, by_agent=guide_reply is not None)

    row = _row_to_dict(db.table(TABLE).insert(_payload(session, include_ids=True)).execute().data)
    if row is None:
        raise QualificationError("Failed to create the conversation")
    run_id = None
    try:
        run_id = cost_tracking_service.start_agent_run(
            db=db,
            user_id=user_id,
            agent_kind=AGENT_KIND,
            qualification_session_id=session["id"],
            metadata={"idea_id": session["idea_id"]},
        )
    except Exception as exc:
        logger.warning("[qualification] cost-run start failed (continuing): %s", exc)
    _log_costs(db, user_id, run_id, costs)
    _remember(
        db, user_id, session, parsed.get("memories"), conversation=f"idea-guide/{session['id']}"
    )
    return _normalize_row(dict(row))


def continue_session(
    *,
    db,
    ai_layer,
    session_id: str,
    user_id: str,
    user_message: str,
    guide_reply: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """The founder's reply and the guide's answer (Manifest's model, or the calling agent's via
    ``guide_reply``). Nothing is saved if the guide can't answer."""
    session = _with_founder_reply(db, user_id, session_id, user_message)
    run_id = _find_agent_run_id(db=db, session_id=session_id)
    costs: list = []
    try:
        parsed, research = _reply(db, ai_layer, user_id, session, guide_reply, costs)
    finally:
        _log_costs(db, user_id, run_id, costs)  # calls that ran are billed even on failure
    _apply_turn(session, parsed, research, by_agent=guide_reply is not None)
    session["updated_at"] = _now_iso()
    persisted = _persist_update(db=db, session_id=session_id, session=session)

    _remember(db, user_id, session, parsed.get("memories"), conversation=f"idea-guide/{session_id}")
    if persisted.get("status") == "complete" and run_id:
        try:
            cost_tracking_service.complete_agent_run(db=db, run_id=run_id, status="complete")
        except Exception as exc:
            logger.warning("[qualification] cost-run complete failed: %s", exc)
    return persisted


def link_session(*, db, session_id: str, user_id: str, idea: dict[str, Any]) -> dict[str, Any]:
    """Attach a conversation to an idea (from :func:`editable_idea`). Idempotent."""
    session = get_session(db=db, session_id=session_id, user_id=user_id)
    if session is None:
        raise QualificationError("Session not found")
    if session.get("idea_id") == idea["idea_id"]:
        return session
    response = (
        db.table(TABLE)
        .update({"idea_id": idea["idea_id"], "updated_at": _now_iso()})
        .eq("id", session_id)
        .eq("user_id", user_id)
        .execute()
    )
    row = _row_to_dict(response.data)
    if row is None:
        raise QualificationError("Failed to link the conversation to the idea")
    return _normalize_row(dict(row))


def get_session(*, db, session_id: str, user_id: str) -> dict[str, Any] | None:
    response = (
        db.table(TABLE).select("*").eq("id", session_id).eq("user_id", user_id).limit(1).execute()
    )
    rows = response.data or []
    return _normalize_row(dict(rows[0])) if rows else None


def list_sessions(*, db, user_id: str) -> list[dict[str, Any]]:
    response = (
        db.table(TABLE)
        .select("*")
        .eq("user_id", user_id)
        .order("created_at", desc=True)
        .limit(50)
        .execute()
    )
    return [_normalize_row(dict(r)) for r in response.data or []]


def _find_agent_run_id(*, db, session_id: str) -> str | None:
    """The agent_runs row for this session, or None (older sessions, or a failed insert)."""
    try:
        response = (
            db.table("agent_runs")
            .select("id")
            .eq("qualification_session_id", session_id)
            .order("started_at", desc=True)
            .limit(1)
            .execute()
        )
        rows = response.data or []
        if rows:
            return str(rows[0].get("id"))
    except Exception as exc:
        logger.debug("[qualification] agent_run lookup failed: %s", exc)
    return None


def _payload(session: dict[str, Any], *, include_ids: bool = False) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "status": session.get("status"),
        "transcript": json.dumps(session.get("transcript") or []),
        "next_question": session.get("next_question"),
        "turn_count": session.get("turn_count"),
        "qualification_score": session.get("qualification_score"),
        "qualification_explanation": session.get("qualification_explanation"),
        "updated_at": session.get("updated_at"),
    }
    for field in QUALIFICATION_FIELDS:
        payload[field] = session.get(field)
    if include_ids:
        for key in ("id", "user_id", "idea_id", "initial_idea_text", "created_at"):
            payload[key] = session.get(key)
    return payload


def _persist_update(*, db, session_id: str, session: dict[str, Any]) -> dict[str, Any]:
    response = db.table(TABLE).update(_payload(session)).eq("id", session_id).execute()
    row = _row_to_dict(response.data)
    if row is None:
        raise QualificationError("Failed to save the conversation")
    return _normalize_row(dict(row))
