# 0027. Nothing is out of an agent's reach: hand-offs and a connectors directory

- Status: Proposed (2026-11-28). Amends [0004](0004-agents-get-everything-through-one-plugin.md) and [0022](0022-standing-approvals.md).
- Code: `backend/app/services/identity/handoffs.py`, `backend/app/routes/handoff_routes.py`, `backend/app/graphql/resolvers/handoffs.py`, `backend/app/services/integrations/directory.py` (`connectors`), `backend/app/services/identity/profile_picture.py`, `backend/app/security/step_up.py` (`STEP_UP_REQUIRED`), `scripts/generate_agent_tools.py` (`REPLACED_BY`), `deploy/cloudflare/src/mcp-account.mjs`; tests `backend/tests/test_handoffs.py`, `deploy/cloudflare/tests/mcp.test.mjs`, `tests/tooling/test_agent_plugin.py`.

## Context

ADR 0004 gave agents every tool, but an audit of the agent surface found places where an agent hit a wall and could only say "do it in the app":

- `TOOLS.md` ended with **"Not available to agents"**: saving an OpenAI or Apollo.io key, connecting an integration with tokens, granting a standing approval, uploading a profile picture, logging out, plus three operations that agents simply do differently.
- **Step-up was a dead end.** API keys, export, erasure, bulk export and admin role changes need a sign-in from the last five minutes. An agent session is minted once, so after five minutes these failed. The REST refusal was a `401`, which the MCP Worker read as "sign-in expired", and the error pointed at `/api/auth/step-up`, a route that doesn't exist.
- Skills said "stays in the app" and "add your key in Account → AI settings", and nothing told an agent which connectors exist, which are missing, or how to connect them.

Some of these steps really must be done by the person's own hand: typing a secret, approving a provider's sign-in, picking a file, giving standing permission (ADR 0022), confirming it's really them. The fix is to make the agent able to *hand* those steps to the person, not to remove the rule.

## Decision

**Hand-offs.** When a step needs the person, the agent gets a link instead of a refusal. A hand-off is a short-lived (15 minutes) HS256 token signed with a key derived from the session secret, bound to the person, to the agent session that asked, and to exactly what will happen (for a standing approval: the handles, weekly cap and days, validated by `policy.check_grant` before the link exists). Nothing is stored until the person acts. `GET /api/handoff` shows what will happen and `POST /api/handoff` does it, under the rules of the agent and CLI approval pages:

- only a browser signed in (cookie) as that person; a request carrying `Authorization` is refused, so an agent can't complete its own hand-off; guests are refused;
- `step_up` and `standing_approval` need an Open Media sign-in from the last five minutes (the page sends the person to sign in and back);
- the form carries an HMAC token bound to the browser session and the link (CSRF). The page has no inline styles or scripts (strict CSP).

| Hand-off | Asked for with | Done on the page | Agent checks with |
|---|---|---|---|
| `step_up` | `request_step_up`, or automatically by the Worker | writes a 5-minute `step_up_verifications` row for the agent's session | retry the tool |
| `openai_key`, `apollo_key` | `start_integration_connection` (`openai`, `apollo`) | the key is validated and stored encrypted; never shown to the agent | `ai_key_status`, `apollo_key_status` |
| `standing_approval` | `request_standing_authorization` | `policy.grant` | `standing_authorizations` |
| `profile_picture` | `request_profile_picture_upload` | upload (type sniffed, 3 MB) | `me` |

`set_profile_picture_from_url` sets a picture from a public https image through `safe_http`, with no hand-off at all. `logout_user` is now a tool (destructive, `confirm: true`): it disconnects the agent itself.

**Step-up is recognisable.** Every refusal uses `STEP_UP_REQUIRED` ("Re-authentication required: … call request_step_up …"). The Worker treats a `401` with `X-Step-Up-Required` or that GraphQL error as step-up, not as an expired sign-in: it asks the backend for a hand-off with the same token and returns `step_up_required` with `action_required.url`, so the agent hands over one link and retries.

**A connectors directory.** `connectors` lists everything Manifest can use (Open Media, OpenAI key, GitHub, Gmail, Apollo.io key, Google, and every partner the person added), whether it's connected (read from storage, never a live call), what it unlocks, which tools need it, and how to connect it. `start_integration_connection` is the single entry point for connecting anything, keys included. Open Media's entry also points to the Open Media plugin for the rest of the inbox and feed. `/manifest:connect` walks through it.

**No "not available" list.** `EXCLUDED` becomes `REPLACED_BY`: each operation that isn't a tool names the tool that does its job, and the generator fails if that tool doesn't exist or if a REST command takes a file without one. `TOOLS.md` calls the section "Same job, another tool". Calling an old name over MCP answers with the pointer (`use_instead`) instead of "Unknown tool". `check.py` area `plugin` fails when any skill, command, README, Gemini context, `/mcp` instructions or tool description says something is out of reach, and when the main skill, Gemini context or `/mcp` instructions don't teach `connectors` and `start_integration_connection`.

## Consequences

- An agent can finish every task in Manifest; at worst it hands the person one link. ADR 0022's rule holds: only the person gives a standing approval, now from a link the agent prepared, in their own browser, with a fresh sign-in.
- A leaked hand-off link is useless to anyone else: it opens only in a browser signed in as the same person, and for step-up only that person's agent session benefits, for five minutes. A link can be reused until it expires; each use repeats the same, already-approved action.
- Revoking an agent session also revokes its step-up rows (`revoke_step_up_for_session`).
- `connect_github` still takes a token for scripts; skills keep telling agents to use `start_integration_connection` or `manifest github connect` instead.
- Not yet: MCP URL-mode elicitation (`elicitation/create` with `mode: "url"`, 2025-11-25). The Worker is stateless JSON-RPC without a server-to-client channel, so links travel in tool results; when it gains one, the same hand-off URLs can be sent as elicitations.
