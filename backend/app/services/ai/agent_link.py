"""The person's own agent as Manifest's model: AI work with no API key (ADR 0033).

``manifest bridge`` on their computer keeps one stream open to Manifest, signed in with their
own CLI session. When they have no OpenAI key, :class:`~app.services.ai.router.AIRouter` hands
each model call here; the bridge runs it with Claude Code, Codex or another agent over the
Agent Client Protocol (ACP) and posts the text back. Manifest never sees the agent's login.

- One person's work only ever goes to a stream opened with that person's own session.
- A job is delivered at most once. The bridge acknowledges it at once; no acknowledgement in
  :data:`ACK_SECONDS` means the computer is asleep or gone, and that stream is dropped, so a
  request fails in seconds with a plain message instead of hanging.
- State is in this process only (production runs one, ``WEB_CONCURRENCY=1``). After a restart
  the bridge reconnects by itself.
"""

from __future__ import annotations

import asyncio
import json
import re
import threading
import uuid
from collections.abc import AsyncIterator
from concurrent.futures import Future
from concurrent.futures import TimeoutError as FutureTimeout
from dataclasses import dataclass, field
from typing import Any

from app.utils.logger import logger

ACK_SECONDS = 8.0
JOB_SECONDS = 170.0
HEARTBEAT_SECONDS = 20.0
# The bridge then reconnects, which checks its session again (revoked sessions stop here).
STREAM_SECONDS = 15 * 60.0
MAX_RESULT_CHARS = 400_000

AGENT_ASLEEP = (
    "Your computer isn't answering. Wake it and check that Manifest's bridge is running "
    "(manifest bridge --doctor), then try again."
)
AGENT_TIMED_OUT = "Your agent took too long to answer. Try again."


class AgentLinkError(RuntimeError):
    """The person's agent couldn't answer; the message is for them."""


@dataclass
class Job:
    system: str
    prompt: str
    web_search: bool
    id: str = field(default_factory=lambda: uuid.uuid4().hex)
    accepted: Future[None] = field(default_factory=Future)
    result: Future[dict[str, Any]] = field(default_factory=Future)

    def payload(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "system": self.system,
            "prompt": self.prompt,
            "web_search": self.web_search,
        }


@dataclass(eq=False)
class Link:
    """One open stream: a computer running ``manifest bridge``."""

    agent: str
    loop: asyncio.AbstractEventLoop
    queue: asyncio.Queue[Job | None] = field(default_factory=asyncio.Queue)

    def put(self, job: Job | None) -> None:
        try:
            self.loop.call_soon_threadsafe(self.queue.put_nowait, job)
        except RuntimeError:  # the server is shutting down
            if job is not None:
                _fail(job, AGENT_ASLEEP)


_lock = threading.Lock()
_links: dict[str, list[Link]] = {}  # user id -> their streams, newest last
_jobs: dict[tuple[str, str], Job] = {}  # (user id, job id): nobody can answer another's job


def _fail(job: Job, message: str) -> None:
    if not job.result.done():
        job.result.set_exception(AgentLinkError(message))


def _drop(user_id: str, link: Link) -> None:
    with _lock:
        links = _links.get(user_id) or []
        if link in links:
            links.remove(link)
        if not links:
            _links.pop(user_id, None)


def connected_agent(user_id: str | None) -> str | None:
    """The name of the agent answering for this person now ("Claude Code"), or None."""
    with _lock:
        links = _links.get(str(user_id)) if user_id else None
        return links[-1].agent if links else None


async def stream(user_id: str, agent: str) -> AsyncIterator[str]:
    """One bridge's stream: a JSON line per job, and an empty object to keep it open."""
    link = Link(agent=agent, loop=asyncio.get_running_loop())
    with _lock:
        _links.setdefault(user_id, []).append(link)
    logger.info("[agent-link] connected: %s", agent)
    deadline = link.loop.time() + STREAM_SECONDS
    try:
        yield "{}\n"
        while (left := deadline - link.loop.time()) > 0:
            try:
                job = await asyncio.wait_for(link.queue.get(), min(HEARTBEAT_SECONDS, left))
            except TimeoutError:
                yield "{}\n"
                continue
            if job is None:
                return
            yield json.dumps(job.payload()) + "\n"
    finally:
        _drop(user_id, link)


def accept(user_id: str, job_id: str) -> bool:
    """The bridge has the job. False: unknown, finished or someone else's."""
    with _lock:
        job = _jobs.get((user_id, job_id))
    if job is None:
        return False
    if not job.accepted.done():
        job.accepted.set_result(None)
    return True


def complete(
    user_id: str, job_id: str, *, text: str = "", sources: list[str] | None = None, error: str = ""
) -> bool:
    with _lock:
        job = _jobs.pop((user_id, job_id), None)
    if job is None:
        return False
    if not job.accepted.done():
        job.accepted.set_result(None)
    if error or not text.strip():
        _fail(job, error[:300] or "Your agent gave no answer. Try again.")
    elif not job.result.done():
        job.result.set_result({"text": text[:MAX_RESULT_CHARS], "sources": sources or []})
    return True


def _running_loop() -> asyncio.AbstractEventLoop | None:
    try:
        return asyncio.get_running_loop()
    except RuntimeError:
        return None


def ask(user_id: str, *, system: str, prompt: str, web_search: bool = False) -> dict[str, Any]:
    """Run one model call on the person's agent: ``{"text", "sources"}`` or AgentLinkError.

    Blocks, so call it from a worker thread (every AI service already runs in one).
    """
    while True:
        with _lock:
            links = _links.get(user_id)
            link = links[-1] if links else None
            if link is None:
                raise AgentLinkError(AGENT_ASLEEP)
            if link.loop is _running_loop():
                # The answer arrives through this very loop: waiting here would block it.
                raise RuntimeError("Call the AI from a worker thread (asyncio.to_thread).")
            job = Job(system=system, prompt=prompt, web_search=web_search)
            _jobs[(user_id, job.id)] = job
        link.put(job)
        try:
            job.accepted.result(ACK_SECONDS)
        except FutureTimeout:
            # Forget the job first, so a late computer can't run it after another one did.
            with _lock:
                late = job.accepted.done()  # it answered just now: keep waiting for it
                if not late:
                    _jobs.pop((user_id, job.id), None)
            if not late:
                logger.info("[agent-link] no answer from %s: dropping its stream", link.agent)
                _drop(user_id, link)
                link.put(None)
                continue  # another of their computers may be awake
        try:
            return job.result.result(JOB_SECONDS)
        except FutureTimeout:
            raise AgentLinkError(AGENT_TIMED_OUT) from None
        finally:
            with _lock:
                _jobs.pop((user_id, job.id), None)


# ---- shaping a chat call for an agent, and its answer back ------------------------------

_SOURCES_RULE = (
    "Search the web for this; don't answer from memory. After your answer add one last line: "
    'SOURCES: ["https://…"] with only pages your search returned and you used ([] if none).'
)
_SOURCES_LINE = re.compile(r"\n?[ \t`*]*SOURCES[ \t*]*:[ \t*]*(\[.*?\])[ \t`*]*\s*$", re.S)


def ask_messages(
    user_id: str, messages: list[dict[str, str]], *, web_search: bool = False
) -> dict[str, Any]:
    """:func:`ask` for chat messages. With ``web_search``, ``sources`` are the pages cited."""
    system = [str(m.get("content") or "") for m in messages if m.get("role") == "system"]
    turns = [m for m in messages if m.get("role") != "system"]
    if len(turns) == 1:
        prompt = str(turns[0].get("content") or "")
    else:
        prompt = "\n\n".join(
            f"{'You' if m.get('role') == 'assistant' else 'Person'}: {m.get('content') or ''}"
            for m in turns
        )
    if web_search:
        prompt = f"{prompt}\n\n{_SOURCES_RULE}"
    answer = ask(user_id, system="\n\n".join(system), prompt=prompt, web_search=web_search)
    if not web_search:
        return answer
    text, cited = split_sources(answer["text"])
    found = {_same_page(u) for u in answer["sources"]}
    if found:  # the agent showed its search results: never keep a page that wasn't in them
        cited = [u for u in cited if _same_page(u) in found]
    return {"text": text, "sources": cited}


def _same_page(url: Any) -> str:
    return str(url).split("#")[0].rstrip("/").lower()


def split_sources(text: str) -> tuple[str, list[str]]:
    """The answer without its SOURCES line, and that line's http(s) URLs."""
    match = _SOURCES_LINE.search(text)
    try:
        if match:
            text, listed = text[: match.start()], json.loads(match.group(1))
        else:  # asked for JSON, some models put the line inside the object
            whole = json.loads(text)
            listed = whole.pop("SOURCES", []) if isinstance(whole, dict) else []
            text = json.dumps(whole) if listed else text
    except ValueError:
        listed = []
    listed = listed if isinstance(listed, list) else []
    urls = [u.strip() for u in listed if isinstance(u, str)]
    unique = dict.fromkeys(u for u in urls if re.match(r"https?://[^\s]+$", u))
    return text.strip(), list(unique)
