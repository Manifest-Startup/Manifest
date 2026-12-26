"""Agents over the Agent Client Protocol, and Manifest's AI work on them (ADR 0033)."""

from __future__ import annotations

import asyncio
import io
import json
import sys
from pathlib import Path

import httpx
import pytest
from manifest_cli import acp_agents, agent_link, agents, config
from manifest_cli import bridge_setup as setup

FAKE = [sys.executable, str(Path(__file__).with_name("fake_acp_agent.py"))]


async def _events(agent, prompt):
    return [e async for e in agent.turn(prompt)]


def _agent(tmp_path):
    return agents.make_agent(f'acp:"{FAKE[0]}" "{FAKE[1]}"', cwd=str(tmp_path))


def test_any_acp_agent_keeps_one_session_and_speaks_whole_sentences(tmp_path):
    async def run():
        agent = _agent(tmp_path)
        first, second = await _events(agent, "hello"), await _events(agent, "again")
        agent.stop()
        return first, second

    first, second = asyncio.run(run())
    assert first == [("say", "s1 heard hello."), ("say", "Bye")]
    assert second[0] == ("say", "s1 heard again.")


def test_only_manifests_own_tools_are_approved(tmp_path):
    async def run():
        agent = _agent(tmp_path)
        out = await _events(agent, "ask-shell"), await _events(agent, "ask-manifest")
        agent.stop()
        return out

    shell, manifest = asyncio.run(run())
    assert shell == [("say", "answer: no")]
    assert manifest == [("say", "answer: yes")]


def test_interrupting_keeps_the_session_for_the_next_question(tmp_path):
    async def run():
        agent = _agent(tmp_path)
        heard = []
        async for event in agent.turn("long"):
            heard.append(event)
            await agent.interrupt()
        after = await _events(agent, "next")
        agent.stop()
        return heard, after

    heard, after = asyncio.run(asyncio.wait_for(run(), 20))
    assert heard[0] == ("say", "First sentence.")
    assert after[0] == ("say", "s1 heard next.")


def test_an_agent_that_dies_is_started_again(tmp_path):
    async def run():
        agent = _agent(tmp_path)
        died, after = await _events(agent, "die"), await _events(agent, "back")
        agent.stop()
        return died, after

    died, after = asyncio.run(asyncio.wait_for(run(), 20))
    assert died[-1][0] == "error"
    assert after[0] == ("say", "s1 heard back.")  # resumed, not a new conversation


def test_claude_and_codex_use_acp_when_the_adapters_are_there(monkeypatch):
    assert isinstance(agents.make_agent("claude"), agents.ClaudeCodeAgent)
    assert isinstance(agents.make_agent("codex"), agents.CodexAppAgent)
    monkeypatch.setattr(acp_agents, "ready", lambda key: True)
    assert isinstance(agents.make_agent("claude"), acp_agents.AcpAgent)
    assert isinstance(agents.make_agent("codex"), acp_agents.AcpAgent)


def test_an_adapter_of_another_version_is_not_used():
    package = acp_agents.adapters_dir() / "node_modules/@agentclientprotocol/codex-acp"
    (package / "dist").mkdir(parents=True)
    (package / "dist" / "index.js").write_text("")
    (package / "package.json").write_text(json.dumps({"version": "0.0.1"}))
    assert acp_agents.adapter_entry("codex") is None
    version = acp_agents.VERSIONS["codex-acp"]
    (package / "package.json").write_text(json.dumps({"version": version}))
    assert acp_agents.adapter_entry("codex") == package / "dist" / "index.js"


# -- a model for the server --------------------------------------------------------------


@pytest.fixture
def model(monkeypatch):
    monkeypatch.setattr(acp_agents, "command_for", lambda key: FAKE)
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-test")


def _run(prompt, key="claude", **kwargs):
    async def run():
        runner = acp_agents.ModelRunner(key)
        try:
            return [
                (await runner.run("Be brief.", p, web_search=False, **kwargs))[0] for p in prompt
            ]
        finally:
            await runner.close()

    return asyncio.run(asyncio.wait_for(run(), 20))


def test_every_job_is_a_new_session(model):
    assert _run(["one", "two"]) == ["s1 heard one. Bye", "s2 heard two. Bye"]


def test_the_agent_never_gets_an_api_key(model):
    assert _run(["env"]) == ["[]"]


@pytest.mark.parametrize("key", ["claude", "codex"])
def test_a_job_that_reaches_for_a_tool_is_stopped(model, key):
    with pytest.raises(acp_agents.AcpError, match="isn't allowed"):
        _run(["tool"], key)


def test_a_job_has_no_tools_settings_or_saved_session(tmp_path, monkeypatch):
    options = acp_agents.ModelRunner("claude")._meta("x", False)["claudeCode"]["options"]
    assert options["tools"] == options["settingSources"] == []
    assert options["strictMcpConfig"] is True and options["persistSession"] is False

    monkeypatch.setenv("CODEX_HOME", str(tmp_path))
    (tmp_path / "config.toml").write_text('[mcp_servers.mail]\ncommand = "mail"\n')
    codex = acp_agents.ModelRunner._codex_config(False)
    assert codex["mcp_servers"] == {"mail": {"enabled": False}}
    assert codex["web_search"] == "disabled"
    assert codex["features"]["shell_tool"] is False


# -- the link to Manifest ------------------------------------------------------------------


class _Runner:
    key = "claude"

    def __init__(self, key):
        self.key = key

    async def run(self, system, prompt, *, web_search):
        if prompt == "bad":
            raise acp_agents.AcpError("it broke")
        return f"{system}/{prompt}/{web_search}", ["https://a.example"]

    async def close(self):
        return None


def _link(monkeypatch, jobs, *, accept=204, status=200):
    monkeypatch.setattr(config, "token", lambda *_: "tok")
    monkeypatch.setattr(config, "base_url", lambda *_: "https://manifest.test")
    seen, log = [], io.StringIO()

    def handle(request: httpx.Request) -> httpx.Response:
        assert request.headers["authorization"] == "Bearer tok"
        if request.url.path.endswith("/stream"):
            lines = "{}\n" + "".join(json.dumps(j) + "\n" for j in jobs)
            return httpx.Response(status, content=lines)
        seen.append((request.url.path, json.loads(request.content or b"null")))
        return httpx.Response(accept if request.url.path.endswith("/accept") else 204)

    link = agent_link.AgentLink(
        lambda: "claude",
        lambda line: log.write(line + "\n"),
        transport=httpx.MockTransport(handle),
        make_runner=_Runner,
    )
    return link, seen, log


def test_a_job_is_accepted_run_and_answered(monkeypatch):
    job = {"id": "j1", "system": "S", "prompt": "secret plan", "web_search": True}
    link, seen, log = _link(monkeypatch, [job])
    asyncio.run(link._connect("tok", "claude"))
    assert seen == [
        ("/api/agent-link/jobs/j1/accept", None),
        (
            "/api/agent-link/jobs/j1",
            {"text": "S/secret plan/True", "sources": ["https://a.example"]},
        ),
    ]
    assert "secret plan" not in log.getvalue()


def test_a_job_the_server_gave_up_on_is_not_run(monkeypatch):
    link, seen, _ = _link(monkeypatch, [{"id": "j1", "prompt": "p"}], accept=404)
    asyncio.run(link._connect("tok", "claude"))
    assert [path for path, _ in seen] == ["/api/agent-link/jobs/j1/accept"]


def test_a_failure_is_reported_in_words(monkeypatch):
    link, seen, _ = _link(monkeypatch, [{"id": "j1", "prompt": "bad"}])
    asyncio.run(link._connect("tok", "claude"))
    assert "it broke" in seen[-1][1]["error"]


def test_a_refused_sign_in_says_so_and_stops_asking(monkeypatch):
    link, seen, log = _link(monkeypatch, [], status=401)

    async def run():
        task = asyncio.ensure_future(link.run())
        await asyncio.sleep(0.2)
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)

    asyncio.run(run())
    assert link.status == agent_link.SIGNED_OUT
    assert "manifest login" in log.getvalue()


def test_drafts_use_the_chosen_agent_or_one_that_can(monkeypatch):
    monkeypatch.setattr(acp_agents, "ready", lambda key: key in ("claude", "codex"))
    chosen = setup.BridgeSettings(default="codex")
    other = setup.BridgeSettings(default="aider")
    assert agent_link.choose_agent(chosen, ["claude", "codex"]) == "codex"
    assert agent_link.choose_agent(other, ["aider", "claude"]) == "claude"
    assert agent_link.choose_agent(other, ["aider"]) is None
