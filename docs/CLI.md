# Manifest CLI

`manifest` does everything you can do in Manifest from a terminal: every GraphQL query and mutation is a command, plus sign-in, the REST-only features and two escape hatches. Design and security: [ADR 0003](adr/0003-manifest-cli-browser-login.md).

## Install

```bash
pip install -e mcp_server          # from a checkout; installs `manifest` and `manifest-mcp`
manifest --help
eval "$(manifest completion zsh)"  # or: manifest completion bash
```

Python 3.11+ recommended (3.10 works). The only runtime dependency the CLI uses is `httpx`.

## Sign in

```bash
manifest login                                  # https://manifeststartup.com
manifest login --base-url http://localhost:8000 # a local backend
manifest whoami
manifest logout                                 # revokes this computer's session
```

`login` opens Manifest in your browser. Sign in with Open Media if needed (passkeys and MFA apply); if your browser's sign-in is more than 5 minutes old, Manifest sends you through Continue with Open Media once more to confirm it's you. Then click **Allow** on "Allow Manifest CLI on this computer?". The CLI receives a session labelled `Manifest CLI · <hostname>` that lasts 30 days (14 days without use) and appears under Account → Security → Active sessions, where you can revoke it. There is no refresh: run `manifest login` again when it expires. Guest workspaces can't use the CLI; sign in first (your guest ideas merge into the account).

The session is stored in `~/.config/manifest/cli.json` (mode 0600) with the base URL. `MANIFEST_CONFIG` moves that file; `MANIFEST_API_URL` and `MANIFEST_API_TOKEN` override it (CI, a second deployment). Every request sends `Authorization: Bearer <token>`.

Routes that need a recent sign-in (create, rotate or revoke API keys; DSAR rectify or erase) answer `401` with `X-Step-Up-Required`, and the CLI says so. Because approving the CLI always needs a fresh sign-in, which the new CLI session inherits, re-running `manifest login` restores step-up access: run it, then retry within 5 minutes. Or run `manifest request-step-up` and open the link it prints to confirm in the browser (ADR 0027). `manifest logout` clears `cli.json` only when the revoked token came from it; with `--token` or `MANIFEST_API_TOKEN` the saved login stays.

## Voice

```bash
pip install -e 'mcp_server[voice]'   # adds websockets + sounddevice
manifest voice                       # talk; the mic mutes while Manifest speaks
manifest voice --barge-in            # with headphones: interrupt it any time
manifest voice --text                # type instead (needs only websockets)
```

`manifest voice` joins the same live voice agent as the web app (`WS /api/voice-agent/live`, see [VOICE_AGENT_API.md](VOICE_AGENT_API.md)). Speech recognition, the model, Manifest's tools and speech run on the server with your own OpenAI key, so it can do everything these commands can; it asks for a spoken yes before anything destructive. The CLI only moves audio (16 kHz up, 24 kHz down) and prints the conversation and each action it takes.

### Voice in the app with no OpenAI key: `manifest bridge`

Set it up from nothing in one step (installs the CLI with uv, sets up every agent it finds and starts the bridge at login):

```bash
curl -fsSL https://manifeststartup.com/voice.sh | sh
curl -fsSL https://manifeststartup.com/voice.sh | sh -s -- --agent codex --workdir ~/Projects/app
```

```bash
manifest bridge --install                  # save the settings, start at login (HTTPS for Safari), wait until the agent can answer
manifest bridge --install --agent codex --workdir ~/Projects/app   # Codex, in a project it trusts
manifest bridge --use codex                # switch the agent that answers (claude, codex, or active); the running bridge switches at once
manifest bridge --doctor [--probe]         # check agents, folders, sign-in, bridge, Safari and voice; --probe sends each agent a test turn
manifest bridge --restart | --uninstall    # restart the login item, or stop starting it at login (settings are kept)
manifest bridge                            # run in the foreground with exactly the saved settings
manifest bridge --agent claude --continue  # a one-off foreground run with these options (not saved)
manifest bridge --model default            # keep the agent's own model (voice uses Claude's haiku by default, for speed)
manifest bridge --cartesia-key             # speak in Cartesia's voice, as in Pipecat's demos (key kept in the Keychain)
```

**Several agents, one bridge ([ADR 0023](adr/0023-one-bridge-several-agents.md)).** The settings live in `~/.config/manifest/bridge.json` (mode 0600), and the login item, the foreground bridge and the app all use the same file, so restarts and upgrades keep your agents, folders and options. By default (`active`) voice answers with the agent you used most recently on this computer, judged from the time of each agent's newest session file (their contents are never read). Say "switch to Codex" or "go back to Claude", or run `manifest bridge --use codex`, to switch. The new agent gets the conversation so far, so it carries on without asking again, and each agent keeps its own session when you switch back. An agent you chose by name is never silently replaced by another.

**How it talks, and your tone of voice ([ADR 0024](adr/0024-a-voice-that-sounds-like-a-person.md)).** Voice talks like a person on a call: it reacts to what you said, remembers what you told it earlier, gives honest pushback, and keeps answers to a breath or two unless you ask for more. Each turn carries a one-line reminder, so answers start sooner (measured with Claude Code: first sentence 4.0 s → 2.4 s). Markdown is never read aloud. The waveform button in the voice panel turns on tone reading, which is off by default. Your browser then estimates your pace, loudness and pitch against how you sounded earlier in the same conversation, and your agent gets a short hint such as "sounds energized (faster than usual)" to match your energy. No audio leaves your computer, nothing is stored, and the hint never names an emotion.

**Codex and trust.** `codex exec` only answers inside a project it trusts, which means a Git repository. The bridge runs Codex in the folder you choose (`--workdir`; by default the project of your newest Codex session). It never passes `--skip-git-repo-check` and never changes Codex's own trust settings. If the folder isn't a project, setup says so and stops short of "Ready". The bridge only says it is ready once the agent's checks pass: installed, signed in, and a folder it can work in. `/health` reports `ready`, `problems` (`code`, `message`, `fix`) and `agents`, and the app shows the next step instead of failing on the first question.

The browser listens, and on Apple silicon the answer is spoken in Kokoro's natural `af_heart` voice, made on the GPU (`pip install 'manifest-mcp[natural-voice]'`; the setup command installs it). Elsewhere the browser's own voice speaks. The first word comes about 3–4 s after you stop talking (2–3 s with the browser's voice). `--voice NAME` picks another Kokoro voice, and `--voice browser` turns it off. You can talk over it: it stops speaking, interrupts the agent, and takes your new question. Tapping the orb or pressing Space also stops it. See [ADR 0017](adr/0017-voice-feels-instant.md).

**Natural voice, no key (Apple silicon, about 16 GB of RAM or more):** with `pip install 'manifest-mcp[local-voice]'` the bridge also runs a Pipecat voice on `ws://127.0.0.1:47822`: Silero VAD and smart-turn, Whisper large-v3-turbo (MLX, quantized), your agent as the brain, and Kokoro's neural voice (`--voice af_heart`). On smaller Macs it stays off, because the models swap and answers would take seconds; `--voice af_heart` forces it on. The first start downloads the models (about 1 GB).

**Drafts with no key, too ([ADR 0033](adr/0033-your-own-agent-is-manifests-model.md)).** While the bridge runs and the CLI is signed in (`manifest login`, once every 30 days), Manifest's own AI features (the idea guide, documents, the canvas, research) run on your agent from any device signed in to your account, as long as this computer is awake. The bridge talks to Claude Code and Codex through the [Agent Client Protocol](https://agentclientprotocol.com); `--install` adds their official adapters (about 90 MB in `~/.local/share/manifest/acp`, needs Node.js 22 or newer). This work runs with no access to your files, shell or other tools, only a web search when Manifest asks for research. It counts toward your agent's own plan limits. A saved OpenAI key is used instead if you have one. `manifest bridge --doctor` shows whether it is connected. Without Node.js or the sign-in, voice still works, and **Generate** sends the request to your agent from this computer's browser.

Any other agent that speaks ACP can answer voice: `manifest bridge --install --agent "acp:gemini --acp"`.

When the installer finishes it opens Manifest. Set `MANIFEST_NO_OPEN=1` to keep the installer from opening the browser.

Keep it running and use voice in the web app or the installed app. With no OpenAI key on the account (or in a vault without signing in), the app's voice button uses the browser's own speech recognition and voice, and each turn goes to your agent through this small server on `http://127.0.0.1:47821`. It answers only Manifest's own pages (`--origin` adds a self-hosted one), so other websites cannot drive your agent; Chrome may ask once to let Manifest reach the local network. No sign-in or key is needed. The note's dictation orb needs neither the bridge nor a key: without a key it uses the browser's recognition (Chrome sends the audio to Google's speech service; Safari uses Apple's).

### Where your vault lives: `manifest vault-folder`

```bash
manifest vault-folder                      # where the vault is on this computer
manifest vault-folder icloud               # move it to iCloud Drive (or documents, home, or a full path)
manifest vault-folder --on-delete keep     # keep copies of notes deleted in Manifest (default: delete)
```

Moving keeps every file (it refuses a place that isn't empty), restarts background sync on the new folder, gives it the Manifest folder icon and saves the choice in `~/.config/manifest/vault.json` for the plugin, the app and voice. It runs the vault script from the Manifest plugin (`manifest_vault.py move`). The running bridge exposes the same thing to Settings → Storage (`GET`/`POST /vault/folder`), and Claude Code may run this one command during voice without asking, so "move my vault to iCloud Drive" works out loud.

A note deleted in Manifest is deleted from the vault too by default (within about 30 s; anything you wrote in it goes to the vault's `.trash/`). `--on-delete keep` keeps your copies instead; it is saved in the same `vault.json` (`on_delete`), shown by `manifest vault-folder` and in Settings → Storage.

### Your Apple Notes: `manifest apple-notes`

```bash
manifest apple-notes                       # your Apple Notes folders and how many notes each has
manifest apple-notes import                # every note becomes a Manifest note (Notes/Apple Notes/…)
manifest apple-notes import --folder Ideas --as ideas   # only the ones that read like startup ideas
manifest apple-notes --open-settings       # Privacy & Security → Automation, if you said no
```

It reads Notes through Apple Events (`osascript`) on this Mac and never changes them; locked notes are skipped. Notes land on the Notes page in the app and in every vault folder; importing again keeps any note you've edited in Manifest. macOS asks once whether Manifest may use Notes: the bridge's app ("Manifest Bridge") carries that reason, so the question appears for voice too. If you said no, macOS doesn't ask again, and the command says where to turn it on. The app's **Import from Apple Notes** button (Notes page) and voice ("import my Apple Notes": the agent writes `[[import:apple-notes]]`, and the bridge runs it, so Codex's read-only sandbox works too) go through the bridge's `POST /notes/apple`.

### Your GitHub: `manifest github`

```bash
manifest github connect                    # links the GitHub login on this computer (gh, or the GitHub plugin's token)
manifest github                            # connected as whom, with which scopes
manifest github-repos --query api          # then every github-* command works
manifest github-issues --repo you/app --state all
manifest github-create-pull-request --repo you/app --title "Add login" --head feature/login
manifest github-merge-pull-request --repo you/app --number 12        # asks first (--yes to skip)
manifest github-workflow-runs --repo you/app                         # is CI green?
manifest github-api --path /notifications                            # anything else (GET)
manifest commands --search github                                    # all 33
```

It's one connection: checked with GitHub, stored encrypted in your account, and shared by the app (Settings → Integrations → GitHub), the agent plugin (`manifest-github` skill) and voice. Connecting or disconnecting anywhere shows everywhere. `--token-stdin` reads a token from a pipe for scripts; `manifest github disconnect` forgets it.

### Your own agent, out loud

```bash
manifest voice --agent claude              # Claude Code answers; Manifest listens and speaks
manifest voice --agent claude --continue   # continue the newest Claude Code session in this folder (also VS Code's)
manifest voice --agent claude --resume <session-id>
manifest voice --agent codex               # OpenAI Codex CLI
manifest voice --agent "./my-agent.sh"     # any command: the turn on stdin, its output is spoken
manifest voice --agent claude --agent-arg=--permission-mode=acceptEdits   # pass flags through
```

With `--agent`, the server runs relay mode: it transcribes and speaks with your OpenAI key, and the agent you already use answers on this computer with its own tools, permissions and history. Claude Code runs as one long-lived process for the whole conversation (it starts while you speak, so its MCP servers and hooks start once), is read-only by default (Manifest plugin tools, Read/Grep/Glob, web search) and is told its replies are spoken. Your Claude Code Stop hooks still run after each answer; a slow one delays the *next* turn, not the answer.

## GraphQL commands

Each query and mutation is a kebab-case command; arguments are flags.

```bash
manifest commands --search idea          # list (add --json for scripts)
manifest ideas                           # readable table
manifest ideas --json                    # raw JSON
manifest create-idea --title "Lawn robots" --description "Autonomous mowing"
manifest idea --idea-id <id> --select "ideaId title isPublished"
manifest update-account --first-name Ada --bio "Founder"   # input-object fields as flags
manifest update-account --input @account.json              # or the whole input: JSON, @file or - (stdin)
manifest delete-idea --idea-id <id> --yes                  # destructive: prompts unless --yes
manifest create-idea --title x --print-query               # show the GraphQL document instead
```

- `--help` on any command shows its description, return type, default fields and flags.
- Default output selects scalar fields two levels deep; `--select` overrides it.
- Destructive mutations (delete, remove, revoke, investments and contributions, disconnect, restore, publish, role changes, account deletion) ask for confirmation, and refuse to run without `--yes` when stdin is not a terminal.
- `--variables` passes all variables as JSON (flags win).
- Some mutations generate documents with your own OpenAI key (Account → AI settings) and can take a while.

## REST commands

| Command | Endpoint |
| --- | --- |
| `manifest keys clients \| create-client \| delete-client <id>` | `/api/keys/clients` |
| `manifest keys create \| rotate \| revoke <key_id>` | `/api/keys/keys` |
| `manifest keys tiers \| usage` | `/api/keys/tiers`, `/api/keys/usage` |
| `manifest privacy consent \| set-consent \| withdraw-consent` | `/api/privacy/consent` |
| `manifest dsar access \| export \| rectify \| object \| erase \| erase-certificate \| retention-exceptions` | `/api/dsar/*` |
| `manifest upload-profile-picture <file>` | `POST /api/account/profile-picture` |
| `manifest github-bootstrap --idea-id … --repo-name …` | `POST /api/integrations/github/bootstrap` |
| `manifest voice-capabilities` | `GET /api/voice-agent/capabilities` |
| `manifest admin dsar-requests \| dsar-overdue \| open-dsar \| update-dsar` (admins) | `/api/admin/dsar/*` |
| `manifest admin breach-timers \| open-breach-timer \| breach-notified \| close-breach-timer` (admins) | `/api/admin/incidents/breach-timers*` |
| `manifest admin sso-tenants \| save-sso-tenant \| rotate-scim-token` (admins) | `/api/sso/admin/tenants*` |
| `manifest trust-center` | `GET /api/trust-center` |

Not wrapped on purpose: voice audio streaming and realtime sessions, internal and admin loops, SSO/SCIM, webhooks, and the API-key `/api/v1` routes (use `manifest api` with `MANIFEST_API_TOKEN=<key>`, or the MCP server).

## Escape hatches

```bash
manifest graphql '{ mySessions { sessionId kind userAgent current } }'
manifest graphql @query.graphql --variables '{"ideaId": "…"}'
manifest api GET /api/keys/usage
manifest api POST /api/keys/clients --data '{"name": "ci"}'
```

## Keeping the CLI complete (maintainers)

The commands come from `mcp_server/src/manifest_cli/catalog.json`, generated from the Strawberry schema (production disables introspection, so the CLI ships the catalog). After **any** GraphQL schema change:

```bash
.venv/bin/python scripts/generate_cli_catalog.py          # regenerate and commit catalog.json
.venv/bin/python scripts/generate_cli_catalog.py --check  # what scripts/check.py (area `cli`) runs
```

`python3 scripts/check.py` and `tests/tooling/test_cli_catalog.py` fail until the catalog matches. A new field name that collides with a built-in or REST command (`login`, `keys`, …) fails generation. Add a resolver docstring or `strawberry.field(description=…)` to improve a command's `--help`; new REST-only user features go in `manifest_cli/rest.py`.
