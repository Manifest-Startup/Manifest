# 0034. Knowledge graphs are stored and searched; API keys work on GraphQL

- Status: Proposed (2026-12-25). Amends "no stored state" in [0006](0006-every-idea-grows-a-cited-knowledge-graph.md) and [0009](0009-the-knowledge-graph-is-a-model-of-the-idea.md); extends [0027](0027-nothing-is-out-of-an-agents-reach.md).
- Code: `backend/app/services/ideas/knowledge_index.py`, `knowledge_graph.read_idea`, GraphQL `searchKnowledge`, `supabase/migrations/20261226120000_idea_knowledge.sql`; `api_v1_routes.graphql_api_key`, `permissions.api_key_permissions`, `schema.API_KEY_BLOCKED_FIELDS`; tests `test_knowledge_index.py`, `test_api_key_graphql.py`, `test_route_parity.py`.

## Context

The knowledge graph was rebuilt every time it was opened, and nothing searched it: search read whole documents and matched exact text, so "scheduling" missed "schedule". Separately, API keys reached about 20 REST routes while the app has over 200 operations, and some admin routes had no command or tool.

## Decision

- **What an idea says on its own is stored** (`idea_knowledge`: passages, concepts, relations), with a stamp of the idea, its canvas and its interviews. A search compares stamps and rebuilds only ideas that changed, so there is no job to run and nothing to invalidate. Links to other ideas and cited documents are still computed when a graph is opened. The table is derived: if it is missing or empty, the same answer is built live.
- **`searchKnowledge`** returns the person's exact sentences and the concepts involved. `universalSearch` uses it to fill the places keyword matches leave. Still no AI, and owner only.
- **An API key works on `POST /graphql`**, held to the permission every field already declares. `read` and `write` reach ideas and documents only; `account.*` must be named. A leaked key can never delete the account, export in bulk, manage sessions or keys, administer, or give itself standing approval.
- **A test walks every route** (`test_route_parity.py`): each is a command, and so a tool, or states why a person never needs it.

## Consequences

- Changing how `knowledge_graph.py` reads an idea means raising `knowledge_index.VERSION`.
- The first search after a deploy, or after `VERSION` changes, builds every idea once.
- Existing keys with `write`, `ideas.*` or `*` scopes can do more than before, within those scopes.
