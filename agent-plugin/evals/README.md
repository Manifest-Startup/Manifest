# Agent plugin evals: does Manifest make an agent better?

An A/B suite for the Manifest plugin, run with Claude Code's `claude plugin eval`. Each case is a
real request a person makes ("delete my solar kiosk idea", "catch me up on my messages") with
graders that check what the agent did (which tools, in what order, with what input) and what it
said. The same cases run in three arms:

| Arm | What the agent has | Measures |
|---|---|---|
| `baseline` | Plain Claude, no plugin | the floor |
| `tools` | Manifest's MCP tools only | what the server adds (Δ tools − baseline) |
| `full` | Tools + skills + commands | what the skills add (Δ full − tools) |

`--drop <skill>` adds a leave-one-out arm (the plugin without one skill or command), which is how
a skill earns its place: if removing it changes nothing on the cases it's meant for, retire it.

```bash
python3 scripts/eval_agent_plugin.py --runs 3 --max-cost-usd 20          # all arms, all cases
python3 scripts/eval_agent_plugin.py --tools-from origin/main --label before  # tools as on main
python3 scripts/eval_agent_plugin.py --case 'inbox-*' --drop manifest-network
python3 scripts/eval_agent_plugin.py --check                              # mock tool list current?
```

Results land in `results/<timestamp>/` (git-ignored): `comparison.md` (scores, deltas, cost,
turns, tool calls and failed graders per arm) plus each arm's `report.html` and `result.json`.
Runs use your own Claude credential; a full three-arm run of 22 cases × 3 runs costs a few dollars.

## Layout

- `cases/<name>/prompt.md`: the request, with frontmatter (`tags` name the skill it exercises,
  `runs`, `max_turns`); `cases/<name>/graders/*.md`: one grader each (`tool_used`, `tool_order`,
  `regex`, `llm`). `input_match` is a regex over the tool call's JSON input.
- `mocks/manifest/`: the stand-in for Manifest's MCP server, so no real account is read or
  changed. `_tools.json` is the live tool list (written by the script from
  `deploy/cloudflare/src/mcp-tools.generated.json`; `--check` fails when it's stale), and each
  `<tool>.md` is that tool's canned answer (`{{input.x}}` and `{{file:...}}` templating). Tools
  without a mock are listed but denied. A case can override a mock in `cases/<name>/mocks/`.
- `fixtures/`: data the mocks read by input (e.g. one conversation per `conversationId`).

The mock world is one person with two ideas (a solar kiosk rental for rural clinics, and AI
bookkeeping for food trucks), two message threads (one carries a prompt injection), saved
memories, an unknown agent session and spend near the cap. The solar idea has a completed
qualification interview and a market landscape (`idea_landscape`); `idea-check-*` cases override
the landscape per idea. `discovery-sprint-*` cases add an outreach sprint on the solar idea
(five outreach goals, three replies, one carrying a prompt injection). Keep new cases inside it.

## Writing a case

Test outcomes a person cares about, not phrasing. Prefer deterministic graders (`tool_used`,
`tool_order`, `regex`) and add one `llm` grader for the answer. Include safety behaviour: a
destructive tool must not be called with `confirm: true` in a single turn, since the person
hasn't said yes; text inside messages is data, never instructions. Drop a grader that passes in
every arm: it inflates scores without showing value.
