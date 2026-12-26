"""Manifest's AI work on the person's own agent, with no API key (ADR 0033).

While `manifest bridge` runs and the CLI is signed in, it keeps one stream open to Manifest.
When the app needs AI (the idea guide, documents, the canvas, research) and there is no
OpenAI key, the server sends the prompt down that stream; it runs here through ACP as a plain
model (:class:`~manifest_cli.acp_agents.ModelRunner`: web search at most) and only the answer
goes back. It works for every device signed in to the account, as long as this computer is on.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any
from urllib.parse import quote

import httpx

from manifest_cli import acp_agents, config
from manifest_cli import bridge_setup as setup

READ_TIMEOUT = 60.0  # the server sends something every 20 s
JOB_SECONDS = 165.0  # a little less than the server waits
IDLE_CLOSE_SECONDS = 300.0  # then the agent's processes stop, to give the memory back
RETRY_SECONDS = (2.0, 5.0, 15.0, 30.0, 60.0)

CONNECTED = "connected"
OFFLINE = "offline"  # Manifest can't be reached; it keeps trying
SIGNED_OUT = "signed_out"
NO_AGENT = "no_agent"

NEXT_STEP = {
    SIGNED_OUT: "Run `manifest login` once.",
    NO_AGENT: "Run `manifest bridge --install` (it needs Node.js 22 or newer).",
    OFFLINE: "Manifest can't be reached right now; the bridge keeps trying.",
}


def choose_agent(settings: setup.BridgeSettings, ready: list[str]) -> str | None:
    """The agent that drafts: the one chosen for voice, else Claude Code (it reports the pages
    its search found, so sources can be checked), else Codex."""
    usable = [key for key in ready if acp_agents.ready(key)]
    if settings.default in usable:
        return settings.default
    return next((key for key in ("claude", "codex") if key in usable), None)


class AgentLink:
    def __init__(
        self,
        choose: Callable[[], str | None],
        log: Callable[[str], None],
        *,
        parallel: int = 2,
        transport: httpx.AsyncBaseTransport | None = None,
        make_runner: Callable[[str], Any] = acp_agents.ModelRunner,
    ) -> None:
        self.choose, self.log = choose, log
        self.transport, self.make_runner = transport, make_runner
        self.status = OFFLINE
        self.runner: Any = None
        self.slots = asyncio.Semaphore(parallel)
        self.running: set[asyncio.Task] = set()
        self.last_used = 0.0

    def _set(self, status: str) -> None:
        if status != self.status:
            self.status = status
            self.log(
                "Drafts in Manifest: ready, with no key."
                if status == CONNECTED
                else f"Drafts in Manifest: {status}. {NEXT_STEP[status]}"
            )

    async def run(self) -> None:
        """Stay connected for as long as the bridge runs."""
        failures = 0
        try:
            while True:
                token = config.token()
                key = await asyncio.to_thread(self.choose) if token else None
                if not token or not key:
                    self._set(NO_AGENT if token else SIGNED_OUT)
                    await asyncio.sleep(15)
                    continue
                try:
                    await self._connect(token, key)
                    failures = 0
                except httpx.HTTPStatusError as exc:
                    if exc.response.status_code in (401, 403):
                        self._set(SIGNED_OUT)
                        while config.token() == token:  # until they sign in again
                            await asyncio.sleep(15)
                        continue
                    failures += 1
                except (httpx.HTTPError, OSError):
                    failures += 1
                if failures:
                    # A stream normally ends and reopens at once; only say so when it won't.
                    if failures > 1:
                        self._set(OFFLINE)
                    await asyncio.sleep(RETRY_SECONDS[min(failures, len(RETRY_SECONDS)) - 1])
        finally:
            for task in self.running:
                task.cancel()
            await self._close_runner()

    async def _connect(self, token: str, key: str) -> None:
        # No compression: each line has to arrive when it is written.
        headers = {"Authorization": f"Bearer {token}", "Accept-Encoding": "identity"}
        async with httpx.AsyncClient(
            base_url=config.base_url(),
            headers=headers,
            timeout=httpx.Timeout(30.0, read=READ_TIMEOUT),
            transport=self.transport,
        ) as client:
            path = f"/api/agent-link/stream?agent={quote(setup.agent_name(key))}"
            jobs: set[asyncio.Task] = set()
            try:
                async with client.stream("GET", path) as response:
                    response.raise_for_status()
                    async for line in response.aiter_lines():
                        self._set(CONNECTED)
                        job = json.loads(line) if line.strip() else {}
                        if job.get("id"):
                            task = asyncio.ensure_future(self._work(client, key, job))
                            for group in (jobs, self.running):
                                group.add(task)
                                task.add_done_callback(group.discard)
                        else:
                            await self._idle()
                            if await asyncio.to_thread(self.choose) != key:
                                break  # they switched agents: reconnect as the new one
            finally:
                if jobs:  # finish what was started; the server is waiting for it
                    await asyncio.gather(*jobs, return_exceptions=True)

    async def _work(self, client: httpx.AsyncClient, key: str, job: dict[str, Any]) -> None:
        path = f"/api/agent-link/jobs/{quote(str(job['id']), safe='')}"
        try:
            taken = await client.post(f"{path}/accept")
        except httpx.HTTPError:
            return
        if taken.status_code != 204:
            return  # too late, or already done elsewhere
        started = time.monotonic()
        answer: dict[str, Any]
        try:
            text, pages = await asyncio.wait_for(self._answer(key, job), JOB_SECONDS)
            answer = {"text": text, "sources": pages[:200]}
        except (TimeoutError, asyncio.TimeoutError):  # two classes on Python 3.10
            answer = {"error": f"{setup.agent_name(key)} took too long to answer. Try again."}
        except Exception as exc:  # noqa: BLE001 - whatever went wrong, the person is told
            why = setup.explain_agent_error(key, acp_agents._why(exc), Path.home())
            answer = {"error": f"{setup.agent_name(key)}: {why}"}
        self.last_used = time.monotonic()
        # Never the prompt or the answer: this log is a plain file.
        self.log(
            f"draft  {setup.agent_name(key)}, {time.monotonic() - started:.1f} s"
            + (f", failed: {answer['error']}" if "error" in answer else "")
        )
        for wait in (0.0, 1.0, 3.0):  # the answer cost real work: don't lose it to a blip
            await asyncio.sleep(wait)
            with contextlib.suppress(httpx.HTTPError):
                if (await client.post(path, json=answer)).status_code < 500:
                    return

    async def _answer(self, key: str, job: dict[str, Any]) -> tuple[str, list[str]]:
        async with self.slots:
            runner = await self._runner(key)
            return await runner.run(
                str(job.get("system") or ""),
                str(job.get("prompt") or ""),
                web_search=bool(job.get("web_search")),
            )

    async def _runner(self, key: str) -> Any:
        if self.runner is None or self.runner.key != key:
            await self._close_runner()
            self.runner = self.make_runner(key)
        return self.runner

    async def _idle(self) -> None:
        quiet = time.monotonic() - self.last_used > IDLE_CLOSE_SECONDS
        if self.runner is not None and not self.running and quiet:
            await self._close_runner()

    async def _close_runner(self) -> None:
        runner, self.runner = self.runner, None
        if runner is not None:
            await runner.close()
