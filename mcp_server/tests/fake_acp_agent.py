"""A small ACP agent for tests: what it does depends on the prompt's first word."""

import asyncio
import json
import os
import sys

import acp
from acp.schema import (
    AgentCapabilities,
    AgentMessageChunk,
    InitializeResponse,
    NewSessionResponse,
    PermissionOption,
    PromptResponse,
    ResumeSessionResponse,
    TextContentBlock,
    ToolCallStart,
    ToolCallUpdate,
)


class Fake(acp.Agent):
    def __init__(self):
        self.count = 0
        self.stopped = asyncio.Event()

    def on_connect(self, conn):
        self.conn = conn

    async def initialize(self, protocol_version, **_):
        return InitializeResponse(
            protocol_version=protocol_version, agent_capabilities=AgentCapabilities()
        )

    async def new_session(self, cwd, mcp_servers=None, **meta):
        self.count += 1
        self.meta = meta
        return NewSessionResponse(session_id=f"s{self.count}")

    async def resume_session(self, session_id, **_):
        return ResumeSessionResponse()

    async def close_session(self, session_id, **_):
        return None

    async def cancel(self, session_id, **_):
        self.stopped.set()

    async def say(self, session_id, text):
        await self.conn.session_update(
            session_id,
            AgentMessageChunk(
                session_update="agent_message_chunk",
                content=TextContentBlock(type="text", text=text),
            ),
        )

    async def prompt(self, prompt, session_id, **_):
        text = prompt[0].text
        word = text.split()[0]
        if word == "env":
            keys = ("OPENAI_API_KEY", "ANTHROPIC_API_KEY")
            await self.say(session_id, json.dumps([k for k in keys if k in os.environ]))
        elif word == "tool":
            await self.conn.session_update(
                session_id,
                ToolCallStart(session_update="tool_call", tool_call_id="t", title="Bash"),
            )
            await self.say(session_id, "ran it")
        elif word in ("ask-shell", "ask-manifest"):
            name = "Bash" if word == "ask-shell" else "mcp__manifest__ideas"
            answer = await self.conn.request_permission(
                session_id=session_id,
                tool_call=ToolCallUpdate(tool_call_id="t", name=name),
                options=[
                    PermissionOption(option_id="yes", name="Yes", kind="allow_once"),
                    PermissionOption(option_id="no", name="No", kind="reject_once"),
                ],
            )
            await self.say(session_id, f"answer: {answer.outcome.option_id}")
        elif word == "long":
            await self.say(session_id, "First sentence. Second")
            await self.stopped.wait()
            self.stopped.clear()
            return PromptResponse(stop_reason="cancelled")
        elif word == "die":
            os._exit(1)
        else:
            await self.say(session_id, f"{session_id} heard ")
            await self.say(session_id, f"{word}. Bye")
        return PromptResponse(stop_reason="end_turn")


if __name__ == "__main__":
    sys.exit(asyncio.run(acp.run_agent(Fake())))
