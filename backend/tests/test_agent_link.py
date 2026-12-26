"""AI work on the person's own agent, with no API key (ADR 0033)."""

from __future__ import annotations

import asyncio
import json
import threading

import pytest
from app.auth.current_user import create_cli_session_token
from app.routes import agent_link_routes
from app.services.ai import agent_link, credentials
from app.services.ai.credentials import MissingOpenAIKeyError
from app.services.ai.router import AIRouter
from cli_fakes import sessions  # noqa: F401 - pytest fixture
from fastapi import FastAPI
from fastapi.testclient import TestClient


class Bridge:
    """A computer with an open stream, answering in its own event loop like the server's."""

    def __init__(self, user_id, answer, *, accepts=True):
        self.user_id, self.answer, self.accepts = user_id, answer, accepts
        self.jobs, self.ready = [], threading.Event()
        self.thread = threading.Thread(target=lambda: asyncio.run(self._run()), daemon=True)

    async def _run(self):
        self.loop, self.task = asyncio.get_running_loop(), asyncio.current_task()
        stream = agent_link.stream(self.user_id, "Claude Code")
        try:
            async for line in stream:
                self.ready.set()
                job = json.loads(line)
                if not job:
                    continue
                self.jobs.append(job)
                if self.accepts:
                    agent_link.accept(self.user_id, job["id"])
                    agent_link.complete(self.user_id, job["id"], **self.answer(job))
        except asyncio.CancelledError:
            pass
        finally:
            await stream.aclose()

    def __enter__(self):
        self.thread.start()
        assert self.ready.wait(5)
        return self

    def __exit__(self, *_):
        if self.thread.is_alive():
            self.loop.call_soon_threadsafe(self.task.cancel)
        self.thread.join(5)


@pytest.fixture(autouse=True)
def no_keys(monkeypatch):
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)


def test_the_router_answers_through_the_persons_agent():
    with Bridge("u1", lambda job: {"text": 'Here it is: {"a": 1} done'}) as bridge:
        with credentials.use_agent_of("u1"):
            router = AIRouter()
            assert router.is_available()
            assert router.chat_json("Go", system_prompt="Be brief") == {"a": 1}
            assert list(router.chat_stream("Go"))
        assert "Be brief" in bridge.jobs[0]["system"]
        assert bridge.jobs[0]["prompt"] == "Go"
        assert bridge.jobs[0]["web_search"] is False
    assert agent_link.connected_agent("u1") is None


def test_speech_and_embeddings_still_need_a_key():
    with Bridge("u1", lambda job: {"text": "x"}) as bridge, credentials.use_agent_of("u1"):
        router = AIRouter()
        assert router.has_key() is False
        assert router.tts("hello") is None
        with pytest.raises(MissingOpenAIKeyError):
            router.embed("hello")
        assert bridge.jobs == []


def test_a_saved_key_wins_over_the_agent():
    with Bridge("u1", lambda job: {"text": "x"}), credentials.use_agent_of("u1"):
        with credentials.use_openai_key("sk-own"):
            assert credentials.current_agent_user() is None


def test_nobody_elses_agent_is_used():
    with Bridge("u1", lambda job: {"text": "x"}), credentials.use_agent_of("u2"):
        assert AIRouter().is_available() is False
        with pytest.raises(MissingOpenAIKeyError):
            AIRouter().chat("Go")


def test_a_background_thread_keeps_the_agent():
    got = []
    with Bridge("u1", lambda job: {"text": "drafted"}):
        with credentials.use_agent_of("u1"):
            thread = credentials.start_thread_with_current_key(
                lambda: got.append(AIRouter().chat("Go"))
            )
        thread.join(5)
    assert got == ["drafted"]


def test_web_research_keeps_only_pages_the_search_returned():
    answer = {
        "text": 'Fact.\nSOURCES: ["https://real.example/a/", "https://made-up.example"]',
        "sources": ["https://real.example/a", "https://other.example"],
    }
    with Bridge("u1", lambda job: answer) as bridge, credentials.use_agent_of("u1"):
        found = AIRouter().web_search("bakeries")
        assert bridge.jobs[0]["web_search"] is True
    assert found["content"] == "Fact."
    assert found["citations"] == ["https://real.example/a/"]


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ('Hi\n\nSOURCES: ["https://a.example"]', ("Hi", ["https://a.example"])),
        ('Hi\n**SOURCES:** ["ftp://a", 3, "https://a.example"]', ("Hi", ["https://a.example"])),
        ('{"x": 1, "SOURCES": ["https://a.example"]}', ('{"x": 1}', ["https://a.example"])),
        ("No sources here", ("No sources here", [])),
        ('{"x": 1}', ('{"x": 1}', [])),
        ('{"SOURCES": 3}', ("{}", [])),
    ],
)
def test_the_sources_line_is_read_and_removed(text, expected):
    assert agent_link.split_sources(text) == expected


def test_a_sleeping_computer_fails_fast_and_is_dropped(monkeypatch):
    monkeypatch.setattr(agent_link, "ACK_SECONDS", 0.1)
    with Bridge("u1", None, accepts=False) as bridge:
        with pytest.raises(agent_link.AgentLinkError, match="isn't answering"):
            agent_link.ask("u1", system="", prompt="Go")
        assert agent_link.connected_agent("u1") is None
        # It wakes later: the work was given up on, so it must not run.
        assert agent_link.accept("u1", bridge.jobs[0]["id"]) is False


def test_the_agents_own_error_reaches_the_person():
    with Bridge("u1", lambda job: {"error": "Claude Code: usage limit reached"}):
        with pytest.raises(agent_link.AgentLinkError, match="usage limit"):
            agent_link.ask("u1", system="", prompt="Go")


def test_the_account_says_which_agent_drafts(monkeypatch):
    from app.graphql.resolvers.integrations import _ai_key_status
    from app.services.ai import user_keys

    monkeypatch.setattr(user_keys, "key_last4", lambda user_id: None)
    assert _ai_key_status("u1").source == "none"
    with Bridge("u1", None):
        status = _ai_key_status("u1")
        assert (status.configured, status.source, status.agent) == (True, "agent", "Claude Code")
        monkeypatch.setattr(user_keys, "key_last4", lambda user_id: "WXYZ")
        assert _ai_key_status("u1").source == "user"


def test_waiting_on_the_servers_own_loop_is_refused_at_once():
    """Blocking the loop that carries the stream could never get an answer."""

    async def run():
        stream = agent_link.stream("u1", "Claude Code")
        await stream.__anext__()
        try:
            with pytest.raises(RuntimeError, match="worker thread"):
                agent_link.ask("u1", system="", prompt="Go")
        finally:
            await stream.aclose()

    asyncio.new_event_loop().run_until_complete(run())


@pytest.mark.parametrize(
    ("module", "function", "mutation"),
    [
        ("app.services.canvas.orchestrator", "regenerate_section", "regenerate_bmc_section"),
        (
            "app.services.canvas.orchestrator",
            "regenerate_all_sections",
            "regenerate_all_bmc_sections",
        ),
        ("app.services.ideas.partner_discovery", "run_discovery", "run_partner_discovery"),
    ],
)
def test_canvas_work_runs_off_the_event_loop(monkeypatch, module, function, mutation):
    import importlib
    from unittest.mock import MagicMock

    from app.graphql.resolvers import canvas
    from app.services.ai import cost_tracking

    seen = []

    def work(**_):
        seen.append(agent_link._running_loop())
        return []

    monkeypatch.setattr(importlib.import_module(module), function, work)
    monkeypatch.setattr(cost_tracking, "enforce_cap_or_raise", lambda **_: None)
    monkeypatch.setattr(canvas, "get_current_user_id", lambda _: "u1")
    monkeypatch.setattr(canvas, "_map_bmc_section", lambda row: row)
    info = MagicMock()
    info.context = {"db": MagicMock(), "request": None}
    resolver = getattr(canvas.CanvasMutation, mutation)
    args = {"section_name": "channels"} if mutation == "regenerate_bmc_section" else {}
    asyncio.new_event_loop().run_until_complete(
        resolver(canvas.CanvasMutation(), info, idea_id="i1", **args)
    )
    assert seen == [None]


# -- who may connect -------------------------------------------------------------------------


@pytest.fixture
def client(sessions):  # noqa: F811
    app = FastAPI()
    app.include_router(agent_link_routes.router)
    return TestClient(app)


def _bearer(user_id, kind="cli"):
    token, _ = create_cli_session_token(user_id, email=None, label="Mac", auth_iat=None, kind=kind)
    return token


def test_only_a_cli_session_in_the_header_may_answer(client):
    path = "/api/agent-link/jobs/j1/accept"
    cli = _bearer("u1")
    assert client.post(path).status_code == 401
    agent = {"Authorization": f"Bearer {_bearer('u1', kind='agent')}"}
    assert client.post(path, headers=agent).status_code == 403
    client.cookies.set("session_token", cli)
    assert client.post(path).status_code == 403
    client.cookies.clear()
    assert client.post(path, headers={"Authorization": f"Bearer {cli}"}).status_code == 404


def test_one_person_cannot_answer_anothers_job(client):
    job = agent_link.Job(system="", prompt="secret", web_search=False)
    agent_link._jobs[("u1", job.id)] = job
    try:
        path = f"/api/agent-link/jobs/{job.id}"
        other = {"Authorization": f"Bearer {_bearer('u2')}"}
        owner = {"Authorization": f"Bearer {_bearer('u1')}"}
        assert client.post(path, json={"text": "forged"}, headers=other).status_code == 404
        assert not job.result.done()
        assert client.post(path, json={"text": "mine"}, headers=owner).status_code == 204
        assert job.result.result(0)["text"] == "mine"
        assert client.post(path, json={"text": "twice"}, headers=owner).status_code == 404
    finally:
        agent_link._jobs.pop(("u1", job.id), None)


# -- a saved key OpenAI rejects ---------------------------------------------------


class Rejecting:
    """An OpenAI client whose key is refused; counts how often it is tried."""

    def __init__(self):
        self.calls = 0
        self.chat = self.completions = self

    def create(self, **_):
        self.calls += 1
        error = RuntimeError("Incorrect API key provided")
        error.status_code = 401
        raise error


@pytest.fixture
def refused(monkeypatch):
    monkeypatch.setattr(credentials, "_rejected", {})
    openai = Rejecting()
    router = AIRouter()
    router._clients["sk-dead"] = openai
    return router, openai


def test_the_agent_takes_over_when_openai_rejects_the_key(refused):
    router, openai = refused
    with Bridge("u1", lambda job: {"text": "From the agent"}):
        with credentials.use_openai_key("sk-dead"), credentials.use_agent_of("u1"):
            assert router.chat("Go") == "From the agent"
            assert router.chat("Again") == "From the agent"
            assert list(router.chat_stream("Go")) == ["From the agent"]
    assert openai.calls == 1  # not retried, and not asked again for a while


def test_a_stream_hands_over_too(refused):
    router, _ = refused
    with Bridge("u1", lambda job: {"text": "From the agent"}):
        with credentials.use_openai_key("sk-dead"), credentials.use_agent_of("u1"):
            assert list(router.chat_stream("Go")) == ["From the agent"]


def test_a_rejected_key_without_an_agent_says_so(refused):
    router, openai = refused
    with (
        credentials.use_openai_key("sk-dead"),
        pytest.raises(credentials.KeyRejectedError, match="didn't accept your key"),
    ):
        router.chat("Go")
    assert openai.calls == 1


def test_the_key_is_tried_again_later(refused, monkeypatch):
    credentials.mark_key_rejected("sk-dead")
    assert not credentials._usable("sk-dead")
    later = credentials.time.monotonic() + credentials._REJECTED_SECONDS + 1
    monkeypatch.setattr(credentials.time, "monotonic", lambda: later)
    assert credentials._usable("sk-dead")
