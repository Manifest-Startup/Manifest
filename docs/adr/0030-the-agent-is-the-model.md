# 0030. The agent is the model: AI work never needs a key when an agent drives Manifest

- Status: Accepted (2026-12-20). Amends [0004](0004-agents-get-everything-through-one-plugin.md) and [0027](0027-nothing-is-out-of-an-agents-reach.md).
- Code: `backend/app/services/ai/agent_paths.py` (`AGENT_PATHS`, `WORKS_WITHOUT_KEY`), `backend/app/services/ai/idea_qualification.py` (`guide_brief`, `guide_reply`), `backend/app/graphql/resolvers/qualification.py` (`ideaGuideBrief`), `scripts/generate_cli_catalog.py` and `scripts/generate_agent_tools.py` (`agent_path`, `agent_next_step`), `deploy/cloudflare/src/mcp-account.mjs` (`errorResult`, instructions); tests `backend/tests/test_agent_paths.py`, `backend/tests/test_idea_qualification.py`, `deploy/cloudflare/tests/mcp.test.mjs`.

## Context

Manifest's own AI (documents, research, the idea guide) runs on the person's OpenAI key. A founder talking to Manifest through Claude Code asked to start the idea guide and was handed a link to add an OpenAI key, while already talking to a capable model. Three things caused it:

- the idea guide had no way for the calling agent to write its messages, so a missing key was a dead end;
- the MCP edge answered every missing-key error with "call `start_integration_connection` … `openai`" first, and the server instructions said "if it is missing, tell them where to add it";
- `find_similar_ideas` returned an empty answer without a key, which read as "nothing similar exists".

The server can't call the agent's model (MCP sampling isn't widely supported, and the agent's subscription isn't Manifest's to use), but it doesn't need to: the agent is already the model in the conversation.

## Decision

**When an agent drives Manifest, the agent does the AI work with its own model, and Manifest stores it under the same rules.** The person's OpenAI key is for Manifest's app.

- `AGENT_PATHS` lists, for every GraphQL operation that uses the key, the tools that let an agent do the same work itself (`document_guide` + `save_idea_document`, `save_bmc_section`, `save_customer_discovery`, `idea_guide_brief` + `guideReply`). Operations that still answer without a key are listed in `WORKS_WITHOUT_KEY`.
- The generators copy each path into the tool's description ("No OpenAI key? You don't need one: …") and into `_call.agent_next_step`; on a missing-key error the edge returns that step and never a key link. The server instructions say "never ask the person for an OpenAI key".
- The idea guide gets an agent path: `ideaGuideBrief` returns the guide's instructions, context and reply format; `startIdeaQualification` / `continueIdeaQualification` take `guideReply`, written by the agent. It goes through the same service: a message is required, fields are coerced, a score still needs enough known fields, memories are written to `Memory/`. No spend cap applies, because Manifest spends nothing.
- An empty answer for lack of a key says so (`SimilarIdeas.searched`, `note`).
- `tests/test_agent_paths.py` finds AI-backed operations from their code and from descriptions that mention the key, and fails on any without an entry, so a new AI feature can't ship that sends an agent to fetch a key.

## Consequences

- Agents never stall on a key; founders using Claude Code, Codex or ChatGPT pay nothing extra to Manifest's AI.
- Work an agent writes is marked (`written_by: "agent"` on guide messages) and follows the same rules as Manifest's.
- Quality depends on the agent's model and its web search; the brief carries Manifest's persona and rules so the result is consistent.
- Asking for a key is still possible when the person wants Manifest's app to generate on its own (`start_integration_connection` with `openai`), but agents don't suggest it.
