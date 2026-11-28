"""Typed questions to the Manifest agent: the same agent as live voice, answering in text.

The ⌘K search box asks this when the person types a question. It uses the voice agent's
system prompt, tools, model and the person's own OpenAI key; only the output changes from
speech to streamed text. Each turn yields events for the client:

    {"type": "delta", "text"}                 answer text, as it is written
    {"type": "manifest.tool", ...}            the same activity events voice sends
    {"type": "manifest.navigate", "path"}
    {"type": "manifest.changed", "tool"}
    {"type": "done", "messages"}              the conversation to send back next turn
    {"type": "error", "error"}

The client keeps the conversation and sends it back with each question, so nothing is
stored on the server. Only user, assistant and tool messages are accepted from the client;
the system prompt is always the server's own.
"""

from __future__ import annotations

import asyncio
import json
from collections.abc import AsyncIterator
from typing import Any

from app.services.voice.live.bot import (
    SYSTEM_PROMPT,
    VoiceSessionContext,
    VoiceSettings,
    VoiceToolHandlers,
    remembered,
)
from app.services.voice.live.tools import AuthExpired, ToolExecutor, model_tool_definitions

# A typed answer can do a few things in a row (find a tool, run it, open the page).
MAX_TOOL_ROUNDS = 6
MAX_HISTORY_MESSAGES = 40
MAX_MESSAGE_CHARS = 8000
MAX_QUESTION_CHARS = 2000

TEXT_MODE = """

This turn is typed, not spoken: the person asked in Manifest's search box (⌘K) and reads \
your answer on screen. Everything above still applies, except how you sound:
- Write, don't speak. Lead with the answer in a sentence or two. Short paragraphs; a short \
list only when it truly helps. Plain words, no headings, no emoji.
- You may name titles and say what you did; still never show ids, tokens or raw URLs from tools.
- Don't greet or sign off, and never call end_conversation.
- Use show_in_app when it helps them see the thing you are talking about."""

_ROLES = {"user", "assistant", "tool"}


def text_system_prompt(session: VoiceSessionContext) -> str:
    described = session.describe()
    return SYSTEM_PROMPT + TEXT_MODE + (f"\n\nRight now: {described}" if described else "")


def _clip(value: Any, limit: int = MAX_MESSAGE_CHARS) -> str:
    return value[:limit] if isinstance(value, str) else ""


def clean_history(messages: Any) -> list[dict[str, Any]]:
    """The client's conversation, reduced to well-formed user/assistant/tool messages.

    The tail is kept, and it never starts with an orphaned tool result (OpenAI rejects one
    without the assistant tool call before it).
    """
    if not isinstance(messages, list):
        return []
    cleaned: list[dict[str, Any]] = []
    for raw in messages[-MAX_HISTORY_MESSAGES:]:
        if not isinstance(raw, dict) or raw.get("role") not in _ROLES:
            continue
        role = raw["role"]
        if role == "tool":
            call_id = _clip(raw.get("tool_call_id"), 120)
            if call_id:
                cleaned.append(
                    {"role": "tool", "tool_call_id": call_id, "content": _clip(raw.get("content"))}
                )
            continue
        message: dict[str, Any] = {"role": role, "content": _clip(raw.get("content"))}
        calls = raw.get("tool_calls") if role == "assistant" else None
        if isinstance(calls, list) and calls:
            message["tool_calls"] = [
                {
                    "id": _clip(c.get("id"), 120),
                    "type": "function",
                    "function": {
                        "name": _clip((c.get("function") or {}).get("name"), 120),
                        "arguments": _clip((c.get("function") or {}).get("arguments")) or "{}",
                    },
                }
                for c in calls
                if isinstance(c, dict) and c.get("id")
            ]
        cleaned.append(message)
    # Drop tool results whose call is no longer in the window, and calls left without results.
    answered = {m["tool_call_id"] for m in cleaned if m["role"] == "tool"}
    called: set[str] = set()
    result: list[dict[str, Any]] = []
    for m in cleaned:
        if m["role"] == "assistant" and m.get("tool_calls"):
            if not all(c["id"] in answered for c in m["tool_calls"]):
                m = {"role": "assistant", "content": m["content"]}
            else:
                called.update(c["id"] for c in m["tool_calls"])
        if m["role"] == "tool" and m["tool_call_id"] not in called:
            continue
        result.append(m)
    return result


def openai_tools() -> list[dict[str, Any]]:
    return [
        {"type": "function", "function": d}
        for d in model_tool_definitions()
        if d["name"] != "end_conversation"
    ]


class _Round:
    """What one model round wrote: its text and the tool calls it asked for."""

    def __init__(self) -> None:
        self.text = ""
        self.calls: dict[int, dict[str, Any]] = {}

    def message(self) -> dict[str, Any]:
        message: dict[str, Any] = {"role": "assistant", "content": self.text}
        if self.calls:
            message["tool_calls"] = [
                {
                    "id": c["id"],
                    "type": "function",
                    "function": {"name": c["name"], "arguments": c["arguments"] or "{}"},
                }
                for c in self.calls.values()
            ]
        return message


async def _read_round(stream: Any, out: _Round) -> AsyncIterator[dict[str, Any]]:
    """Yield text deltas from one streamed completion while collecting its tool calls."""
    async for chunk in stream:
        if not chunk.choices:
            continue
        delta = chunk.choices[0].delta
        if delta.content:
            out.text += delta.content
            yield {"type": "delta", "text": delta.content}
        for piece in delta.tool_calls or []:
            call = out.calls.setdefault(piece.index, {"id": "", "name": "", "arguments": ""})
            call["id"] = piece.id or call["id"]
            if piece.function and piece.function.name:
                call["name"] += piece.function.name
            if piece.function and piece.function.arguments:
                call["arguments"] += piece.function.arguments


async def _run_call(
    handlers: VoiceToolHandlers,
    events: asyncio.Queue[dict[str, Any]],
    call: dict[str, Any],
    out: dict[str, Any],
) -> AsyncIterator[dict[str, Any]]:
    """Run one tool call, yielding its activity as it happens; the result lands in ``out``."""
    try:
        args = json.loads(call["arguments"] or "{}")
    except json.JSONDecodeError:
        args = {}
    task = asyncio.ensure_future(
        handlers.call(call["name"], args if isinstance(args, dict) else {}, call["id"])
    )
    while not task.done() or not events.empty():
        getter = asyncio.ensure_future(events.get())
        await asyncio.wait({task, getter}, return_when=asyncio.FIRST_COMPLETED)
        if getter.done():
            yield getter.result()
        else:
            getter.cancel()
    try:
        out["result"] = task.result()
    except AuthExpired:
        out["result"] = {"error": "Your sign-in has expired. Sign in again to keep going."}


async def run_text_turn(
    *,
    client: Any,
    executor: ToolExecutor,
    session: VoiceSessionContext,
    history: list[dict[str, Any]],
    question: str,
    settings: VoiceSettings | None = None,
) -> AsyncIterator[dict[str, Any]]:
    """Answer one typed question, yielding events as the answer is written and tools run.

    ``client`` is an ``openai.AsyncOpenAI`` (or anything with the same chat API).
    """
    settings = settings or VoiceSettings.from_env()
    events: asyncio.Queue[dict[str, Any]] = asyncio.Queue()
    handlers = VoiceToolHandlers(executor=executor, session=session, sink=events.put)
    system: list[dict[str, Any]] = [{"role": "system", "content": text_system_prompt(session)}]
    memory = await remembered(executor, session)
    if memory:
        system.append({"role": "system", "content": memory})

    conversation = [*history, {"role": "user", "content": question[:MAX_QUESTION_CHARS]}]
    tools = openai_tools()

    for round_number in range(MAX_TOOL_ROUNDS + 1):
        stream = await client.chat.completions.create(
            model=settings.llm_model,
            messages=[*system, *conversation],
            tools=tools if round_number < MAX_TOOL_ROUNDS else None,
            stream=True,
        )
        written = _Round()
        async for event in _read_round(stream, written):
            yield event
        conversation.append(written.message())
        if not written.calls:
            break
        if written.text and not written.text.endswith(("\n", " ")):
            yield {"type": "delta", "text": "\n\n"}
        for call in written.calls.values():
            out: dict[str, Any] = {}
            async for event in _run_call(handlers, events, call, out):
                yield event
            conversation.append(
                {
                    "role": "tool",
                    "tool_call_id": call["id"],
                    "content": json.dumps(out["result"], default=str)[:MAX_MESSAGE_CHARS],
                }
            )

    yield {"type": "done", "messages": conversation[-MAX_HISTORY_MESSAGES:]}
