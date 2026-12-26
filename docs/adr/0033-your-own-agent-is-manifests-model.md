# 0033. Your own agent is Manifest's model, over the Agent Client Protocol

- Status: Accepted (2026-12-25). Extends [0023](0023-one-bridge-several-agents.md) and [0030](0030-the-agent-is-the-model.md).
- Code: `backend/app/services/ai/agent_link.py`, `backend/app/routes/agent_link_routes.py`, `backend/app/services/ai/credentials.py` (`current_agent_user`), `backend/app/services/ai/router.py`; `mcp_server/src/manifest_cli/acp_agents.py`, `mcp_server/src/manifest_cli/agent_link.py`; tests `backend/tests/test_agent_link.py`, `mcp_server/tests/test_acp_agents.py`.

## Context

Manifest's app needed an OpenAI API key for its own AI, even for people who already pay for Claude Code or Codex. ADR 0030 removed the key when an agent drives Manifest, but not when the person uses the app. The bridge also spoke a different private protocol to each agent.

The Agent Client Protocol (ACP) is the open standard editors use to talk to coding agents. Claude Code and Codex have official adapters, and other agents speak it directly.

## Decision

**With no key, the server sends its model calls to the person's own computer, where `manifest bridge` runs them on their agent over ACP.**

- The bridge opens one outbound stream (`GET /api/agent-link/stream`) with the `manifest login` session, so no port is opened. `AIRouter` hands it each text or web-research call. Order: a saved key, then the connected agent, then an operator key. A key OpenAI rejects (401) is skipped for 10 minutes, so the connected agent does the work instead of every draft failing (2026-12-25).
- Only a CLI session in the `Authorization` header is accepted, and work goes only to streams of the same person. A job is delivered at most once; a computer that doesn't acknowledge it in 8 s is dropped, so requests fail quickly with a plain message.
- **The prompt is untrusted.** Each job is a new, unsaved session in an empty folder with every tool off except web search when the job asks for it. Permission requests are declined, and any other tool call ends the job. API keys are removed from the agent's environment, so it can't bill one by accident.
- Citations are kept only if the agent's search returned them, when the agent reports its results (Claude Code does; Codex reports only its queries).
- Voice uses the same ACP client, in the person's folder with their tools and read-only by default. The earlier native transports stay as the fallback without Node.js 22.
- The adapters are pinned and installed without optional packages or install scripts; they run the person's own `claude` and `codex`.

## Consequences

- No API key for the idea guide, documents, canvas and research, on every device, while the computer is awake and online.
- Speech, embeddings and ⌘K summaries still need a key or the bridge on that computer.
- Work counts toward the person's plan limits and is not in Manifest's cost dashboard.
- Codex can't have every built-in helper removed (e.g. its clock); its sandbox is read-only and a job that uses one is stopped.
- The link lives in one server process. Running more than one needs a shared queue first.
- Providers set the terms for using a subscription this way. Review them before promoting this to customers.
