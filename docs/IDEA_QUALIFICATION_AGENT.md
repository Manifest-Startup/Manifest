# Idea Qualification Agent

The conversational pre-build agent that qualifies both the **user** and the
**idea** before Manifest spends LLM tokens generating a Business Model
Canvas, pitch deck, PRD, or patent draft.

This document describes Phase 1 of the wider agentic-automation roadmap.
The cost-tracking foundation, per-section BMC agents, partner-discovery
agent, and bug-fix PR agent are tracked separately and will be wired in
on top of the same primitives once they land.

## Why it exists

Manifest's document pipeline can run the moment someone types an idea, even
when the idea is half-formed. The idea guide turns the front door into a
conversation that leaves the founder better off: it helps them think the idea
through, checks it against the live market, looks for where they fit as its
founder, and gives an honest read when it has enough evidence.

## How the guide behaves

There is **no script and no fixed question**. Every message, the first one
included, is written by the model from the idea, what Manifest remembers about
the founder, research and the conversation so far. The persona (in the prompt):

- **Positive and visionary** — says what the idea could become at its best.
- **Grounded** — uses research, asks for live web research when facts would
  change the advice, and says when evidence is thin. Never invents numbers.
- **Helping first** — each message offers something real (an insight, a
  competitor, a cheap test, a next step) before asking for anything.
- **Founder fit** — connects what the founder brings to what the idea needs.
- **Adaptive** — matches the founder's length, pace and vocabulary, using what
  it remembers about how they like to work.

It still tracks 13 fields (seriousness, domain knowledge, goals, budget,
timeline, execution ability; market need, target customer, feasibility,
defensibility, revenue potential, competition, risks) for its own
understanding, but lets them come up naturally. Answers evolve, so a clear new
value replaces an old one.

## When an agent drives it (no OpenAI key)

An AI agent talking to Manifest (Claude Code, Codex, ChatGPT) is already a model, so it writes
the guide's messages itself ([ADR 0030](adr/0030-the-agent-is-the-model.md)):

1. `ideaGuideBrief(ideaId | initialIdeaText)` or `ideaGuideBrief(sessionId, userMessage)` returns
   the guide's `instructions`, the `context` (memories, research, fields, conversation) and the
   `replyFormat`. It saves nothing.
2. The agent writes the reply (doing its own web research) and sends it as `guideReply` to
   `startIdeaQualification` or `continueIdeaQualification`.
3. The same service rules apply: a message is required, fields are coerced, a score needs at
   least 6 known fields, memories go to `Memory/`. The message is marked `written_by: "agent"`.
   No spend cap is checked, because Manifest's AI isn't used.

## Data model

Single table: `idea_qualification_sessions`
(migration: [`supabase/migrations/20260520120000_idea_qualification_sessions.sql`](../supabase/migrations/20260520120000_idea_qualification_sessions.sql)).
Columns hold the 13 fields, the score, the transcript (`JSONB`; guide entries
may carry a `research` list with queries, findings and sources), the guide's
latest message in `next_question`, a turn counter, the status, and `idea_id`
when the conversation belongs to an idea. Sessions are private to their owner.

## One turn

1. **Recall** the founder's memories (`Memory/` Markdown files in their vault,
   ADR 0021): their style and background from `Memory/General/`, facts about
   the idea from `Memory/<idea>/`. These are shared with every agent the
   person uses.
2. **Ask the model** for its message, fields, up to three lasting facts and,
   optionally, up to two web searches. When it asks for research, the service
   runs it (`perform_web_search_json`) and asks the model once more with the
   findings. A failed search is recorded as "not checked", never hidden.
3. **Save** the reply and fields, then **remember** the facts: facts about the
   founder go to `Memory/General/`, facts about the idea under the idea when
   the session is linked (source `manifest-guide`).

Rules that keep it honest:

- **No fallbacks.** If the model can't answer (no OpenAI key, provider error,
  unusable reply), the call raises an error with a message the person can act
  on, and nothing is saved: no canned question, no turn used.
- **No invented scores.** The session completes only when the model says so
  with a score, and at least 6 of the 13 fields are known.
- **A ceiling, not a script.** After 40 founder turns the service asks the
  person to start a new conversation, to protect their own OpenAI spend.

Prompt: [`backend/app/prompts/idea_qualification.mcp.json`](../backend/app/prompts/idea_qualification.mcp.json).

## GraphQL surface

Defined in [`backend/app/graphql/schema.py`](../backend/app/graphql/schema.py).
Permissions enforced by the `_DefaultDenyAuthExtension` and registered in
`FIELD_PERMISSIONS`:

| Operation | Permission |
| --- | --- |
| `startIdeaQualification(initialIdeaText, ideaId)` | `ideas.write` |
| `continueIdeaQualification(sessionId, userMessage)` | `ideas.write` |
| `linkIdeaQualification(sessionId, ideaId)` | `ideas.write` |
| `ideaQualificationSession(sessionId)` | `ideas.read` |
| `myIdeaQualificationSessions` | `ideas.read` |

All four resolvers go through `get_current_user_id`, and the service
layer scopes every DB read/write to the calling user — there is no path
that returns or mutates another user's session.

## Frontend

`/ideas/qualify` mounts
[`IdeaQualificationPage`](../frontend/src/features/ideas/components/IdeaQualificationPage.tsx).
It opens with a seed-text form, then becomes a chat view once the
session exists (URL is `?session=<id>` so reloads resume in place). On
completion the page shows the score, a plain-English band ("Strong",
"Promising", "Significant gaps", "Not yet ready"), the explanation, and
a single "Convert to an idea" CTA that calls `createIdea` with the
original idea text.

## Operational notes

- **Cost-tracked.** Each session opens an `agent_runs` row with
  `agent_kind='qualification'` linked via `qualification_session_id`.
  Every LLM-calling turn logs an `agent_cost_events` row via the
  `llm_usage_tap` (token counts come from the OpenAI response). The
  run is closed when the session completes. See
  [`docs/COST_TRACKING.md`](COST_TRACKING.md).
- **No background jobs** — every turn runs inside the GraphQL request
  (in a worker thread). If a model call fails, nothing is saved and the
  person can retry the same reply.
- **No guest support yet** — qualification mutations are gated on
  `ideas.write`, which guest sessions hold; however the agent has not
  been hardened for the guest → authenticated merge flow. Treat guest
  qualification as best-effort until the merge path is updated.

## Tests

Backend coverage lives in
[`backend/tests/test_idea_qualification.py`](../backend/tests/test_idea_qualification.py)
and exercises: a model-written opening, field refinement, failures that save
nothing, completion only with a model score and enough fields, the turn
ceiling, research feeding the reply, memories written and recalled, owner
isolation, and linking to an idea the person can edit.

## What this enables next

The qualification session becomes the canonical input for downstream
agents. Once cost-tracking and `agent_runs` land, each BMC-section
generation can be modeled as an agent_run scoped to the qualification
session ID; the score, structured fields, and transcript will flow into
their prompts so the BMC has explicit, justified inputs rather than a
free-text description.
