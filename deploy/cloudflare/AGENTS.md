# Edge Worker — agent guide (child of [`../../AGENTS.md`](../../AGENTS.md))

The single production entry point (`manifest-production` Worker). It serves the built frontend from static assets and proxies backend paths (`/graphql`, `/api/*`, discovery documents, media) to the backend: the FastAPI Docker image as a Cloudflare Container (`src/backend-container.mjs`) when `BACKEND_TARGET` is `container`, otherwise `BACKEND_ORIGIN` (Render, the fallback). See `docs/CLOUDFLARE_MIGRATION.md`.

- `src/index.mjs` routes requests; `src/edge.mjs` holds the proxy and asset logic; `src/mcp*.mjs` serves the public MCP surface; `src/ora-reporting.mjs` handles agent-readiness reporting.
- MCP tool results are written for agents to act on: argument errors name the valid arguments and types, an unknown tool suggests the closest names, backend errors an agent can fix carry a `next_step` (`ERROR_NEXT_STEPS` in `src/mcp-account.mjs`), and results over 80k characters are cut with a note naming the tool's paging arguments. Keep that contract when you change `mcp-account.mjs`; `tests/mcp.test.mjs` covers it. Whether the plugin helps agents at all is measured by `scripts/eval_agent_plugin.py` (`agent-plugin/evals/README.md`).
- The container's environment is the `BACKEND_ENV` secret (JSON object of the backend's variables). Deploys build `backend/Dockerfile`, so they need Docker or Workers Builds; `--containers-rollout=none` deploys only the Worker.
- `wrangler.jsonc` holds vars and routes. `EDGE_SHARED_SECRET` is a secret (`wrangler secret put`) and must match the backend so the origin only accepts edge traffic. Never commit its value.
- Preserve backend routing and static-asset behaviour; add a case to `tests/edge.test.mjs` for every new route.
- One production Worker per project; no versioned copies (`cloudflare-deployment-hygiene` skill).

```bash
npm test                         # node --test tests/*.test.mjs
npx wrangler deploy --dry-run    # bundle check; real deploys only when explicitly asked
```
