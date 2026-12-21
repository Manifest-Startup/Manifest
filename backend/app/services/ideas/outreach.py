"""Customer-discovery messages that people are glad to get, and how they reach Messages.

The rules come from the evidence on founder-led outreach (docs/CUSTOMER_OUTREACH.md):
short (40–90 words), plain words, one true and specific reason for writing to this person,
honest about who is writing and that it is early and not a pitch, one low-pressure question,
an easy way to say no, at most two follow-ups. ``check`` enforces what code can check; the
writing prompt and the agent skill carry the rest.

A prepared message becomes a goal (ADR 0020): it waits in Messages for the founder's yes
(on screen or by voice), is sent from their own mailbox or Open Media account, and any reply
comes back to the goal, where Manifest reports it in the person's own words.
"""

from __future__ import annotations

from typing import Any

from app.services.goals import consent, engine
from app.services.ideas.outreach_writing import (  # noqa: F401  re-exported: callers use outreach.<rule>
    FOLLOW_UP_DAYS,
    MAX_FOLLOW_UP_WORDS,
    MAX_SUBJECT_WORDS,
    MAX_WORDS,
    MIN_FOLLOW_UP_WORDS,
    MIN_WORDS,
    OPT_OUT,
    RULES,
    TARGET_WORDS,
    check,
    finish,
    message_words,
    sender_name,
    words,
)

# ---- into Messages -------------------------------------------------------------------------


def _goal_title(draft: dict[str, Any]) -> str:
    who = draft.get("to_name") or draft.get("prospect_name") or draft.get("to")
    org = draft.get("prospect_name")
    at = f" at {org}" if org and org != who else ""
    verb = "Message" if draft.get("channel") == "open_media" else "Email"
    return f"{verb} {who}{at}"


def _plan(draft: dict[str, Any], prospect: dict[str, Any], idea: dict[str, Any]) -> list[dict]:
    purpose = f"Customer discovery for {idea.get('title') or 'your idea'}"
    if draft.get("channel") == "open_media":
        return engine.outreach_plan(
            draft["to"], draft["body"], purpose=purpose, wait_days=FOLLOW_UP_DAYS
        )
    evidence = [e for e in prospect.get("need_evidence") or [] if e.get("url")][:3]
    return engine.email_outreach_plan(
        to=draft["to"],
        to_name=draft.get("to_name"),
        organization=prospect.get("name") if prospect.get("kind") != "person" else None,
        subject=draft["subject"],
        body=draft["body"],
        why=prospect.get("why_fit") or "",
        evidence=evidence,
        follow_up=draft.get("follow_up"),
        purpose=purpose,
        wait_days=FOLLOW_UP_DAYS,
    )


def queue(
    db: Any,
    user_id: str,
    idea: dict[str, Any],
    state: dict[str, Any],
    prospect_ids: set[str] | None = None,
) -> dict[str, list[str]]:
    """Put prepared messages in Messages, each waiting for the founder's yes. Nothing is sent.
    A message already waiting is updated if its text changed; one already sent is left alone."""
    prospects = {p["id"]: p for p in state.get("prospects") or []}
    out: dict[str, list[str]] = {"queued": [], "updated": [], "needs_recipient": [], "sent": []}
    for draft in state.get("outreach") or []:
        if prospect_ids is not None and draft["prospect_id"] not in prospect_ids:
            continue
        name = draft.get("to_name") or draft["prospect_name"]
        if not draft.get("to"):
            out["needs_recipient"].append(draft["prospect_name"])
            continue
        if draft.get("channel") == "open_media" and not consent.may_message(
            db, user_id, draft["to"]
        ):
            # A handle found on a web page is not consent: email the company instead.
            out["needs_recipient"].append(
                f"{draft['prospect_name']} (@{draft['to']} isn't on your contact list)"
            )
            continue
        prospect = prospects.get(draft["prospect_id"]) or {"name": draft["prospect_name"]}
        try:
            goal = engine.create_goal(
                db,
                user_id,
                title=_goal_title(draft),
                steps=_plan(draft, prospect, idea),
                desired_outcome=f"Hear from {name} how they handle this today.",
                success_criteria=[f"{name} replies"],
                idea_id=idea.get("idea_id"),
                source={
                    "kind": "customer_discovery",
                    "prospect_id": draft["prospect_id"],
                    "via": draft.get("origin") or "agent",
                },
            )
        except engine.GoalError as exc:
            out["needs_recipient"].append(f"{draft['prospect_name']} ({exc})")
            continue
        goal_id = goal["goal"]["id"]
        draft["goal_id"] = goal_id
        if goal.get("existing"):
            if _waiting_text(goal) not in (None, draft["body"]):
                try:
                    engine.edit_draft(
                        db, user_id, goal_id, body=draft["body"], subject=draft.get("subject")
                    )
                    out["updated"].append(name)
                except engine.GoalError:
                    out["sent"].append(name)
            elif _waiting_text(goal) is None:
                out["sent"].append(name)
        else:
            out["queued"].append(name)
    return out


def _waiting_text(goal: dict[str, Any]) -> str | None:
    """The body of the message this goal still holds for approval, if any."""
    for approval in goal.get("approvals") or []:
        if approval.get("status") == "pending":
            return (approval.get("scope") or {}).get("body")
    return None


def queued_summary(result: dict[str, list[str]]) -> list[str]:
    lines = []
    if result["queued"] or result["updated"]:
        n = len(result["queued"]) + len(result["updated"])
        lines.append(
            f"{n} message{'s' if n != 1 else ''} waiting in Messages for your OK; nothing is "
            "sent until you say yes."
        )
    if result["needs_recipient"]:
        lines.append(
            "No verified address yet for "
            + ", ".join(result["needs_recipient"])
            + "; give me their work email and I'll put those in Messages too. (Open Media "
            "messages only go to people on your contact list: your customers and people who "
            "agreed to hear from you.)"
        )
    if result["sent"]:
        lines.append(f"Already sent, left as is: {', '.join(result['sent'])}.")
    return lines
