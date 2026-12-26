<p align="center">
  <a href="https://manifeststartup.com">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-dark.png">
      <img alt="Manifest, free and open source. Start with a thought. See where it takes you. Find out whether an idea is worth pursuing before you commit real time or money. An example idea, help neighbors share extra home-cooked meals nearby, becomes a draft Business Model Canvas with similar ideas, a pitch deck draft and a next step." src=".github/assets/banner-light.png" width="100%">
    </picture>
  </a>
</p>

<p align="center">
  See what already exists, understand an idea's potential and find your next step,<br>without committing to starting a business.
</p>

<p align="center">
  <a href="https://manifeststartup.com"><strong>Website</strong></a> ·
  <a href="https://manifeststartup.com/download"><strong>Get the app</strong></a> ·
  <a href="agent-plugin/README.md"><strong>Use it from your AI</strong></a> ·
  <a href="docs/QUICKSTART.md"><strong>Run it locally</strong></a> ·
  <a href="docs/README.md"><strong>Docs</strong></a>
</p>

<p align="center">
  <a href="https://github.com/Manifest-Startup/Manifest/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/Manifest-Startup/Manifest?style=flat-square&label=release&color=1d1d1f"></a>
  <a href="LICENSE"><img alt="License: AGPL-3.0" src="https://img.shields.io/badge/license-AGPL--3.0-1d1d1f?style=flat-square"></a>
  <a href="agent-plugin/README.md"><img alt="Agent plugin and MCP server" src="https://img.shields.io/badge/agents-plugin%20%C2%B7%20MCP-0071e3?style=flat-square"></a>
  <a href="https://manifeststartup.com"><img alt="Live and free to use" src="https://img.shields.io/badge/live-free%20to%20use-1d8a3a?style=flat-square"></a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/hero-dark.jpg">
    <img alt="The manifeststartup.com landing page on desktop and phone: Start with a thought. See where it takes you. Below it, an example idea, a neighborhood meal exchange, with its similar ideas, business model, pitch deck, product requirements and patent notes drafted." src=".github/assets/hero-light.jpg" width="100%">
  </picture>
</p>

## Why Manifest

Most ideas stay in a notes app because the next step looks like a business plan, a company and a lot of money. Manifest makes the first steps small. **You shouldn't have to become an entrepreneur to be an innovator.**

Write the idea the way you'd say it. Manifest shows what already exists, drafts how it could work and helps you decide what to do next. Stopping is a good outcome too: you learned it cheaply.

<table>
  <tr>
    <td width="33%" valign="top">
      <h3>01 · See what exists</h3>
      Similar ideas and competitors, each with its source, from research papers, Hacker News, GitHub and Wikipedia.
    </td>
    <td width="33%" valign="top">
      <h3>02 · Draft how it could work</h3>
      First drafts of a business model canvas, a pitch deck (PowerPoint export), product requirements and patent notes. They update as the idea changes.
    </td>
    <td width="33%" valign="top">
      <h3>03 · Decide your next step</h3>
      Keep going, invite people to help, start a GitHub repository, or let it go. Ideas stay private until you share them.
    </td>
  </tr>
</table>

## What you can do

| Feature | Where |
| --- | --- |
| **Ideas**: write the thought, iterate on each part, keep versions | `/ideas` |
| **Similar ideas and competitors**, with sources | Idea workspace |
| **First drafts**: business model canvas, pitch deck (PPTX), product requirements, patent notes | `/ideas/:id/:aspect` |
| **Collaborators** as editors, commenters or viewers, with live co-editing | Share on any idea |
| **Notes**: dictate or type; they link to your ideas | `/notes` |
| **Pitch shorts**: a short-video feed of ideas people chose to share | `/pitch-reels` |
| **Messages** about shared ideas, through Open Media | `/messages` |
| **Contribution records**: a private record of what you put into an idea (a record, not an investment) | Account |
| **Manifest Voice**: hands-free navigation and commands | Everywhere, when signed in |
| **GitHub**: start a repository from an idea, seeded from its drafts | Account → GitHub |
| **Your own Claude Code or Codex**, no key, or your own OpenAI key, no markup; Manifest never pays for or proxies your AI use | Account → AI |
| **Try it without an account**, then continue with Open Media to keep your work | `/` and `/login` |

Install it on Mac, Windows, Linux or Android from [`/download`](https://manifeststartup.com/download) (it is the website in its own window, always the latest release), or join the iPhone beta.

## Use it from your AI assistant

Everything you can do in Manifest, your agent can do too, and it asks before anything destructive. The [agent plugin](agent-plugin/README.md) and the hosted MCP server (`https://manifeststartup.com/mcp`) work in Claude, ChatGPT, Codex, VS Code, Cursor, Gemini and Antigravity; the [plugin README](agent-plugin/README.md#install) has every client.

```bash
# Claude Code
claude plugin marketplace add Manifest-Startup/Manifest
claude plugin install manifest@manifest

# Codex
codex plugin marketplace add Manifest-Startup/Manifest
codex plugin add manifest@manifest

# Gemini CLI
gemini extensions install https://github.com/Manifest-Startup/Manifest
```

Through your assistant (early), Manifest can also research a market, find people worth talking to and draft outreach for you to approve, and keep your ideas and notes as an Obsidian-style vault of linked Markdown files on your computer.

## Quick start

**You need:** Python 3.11+, Node.js and npm. No database is required to try it: without Supabase credentials the backend runs in a demo mode with in-memory storage.

```bash
git clone https://github.com/Manifest-Startup/Manifest.git
cd Manifest
python3 -m pip install -e .   # installs the manifest-dev CLI
manifest-dev setup            # backend and frontend dependencies
manifest-dev start            # backend :8000, frontend :3000
```

<p align="center">
  <img alt="A terminal showing manifest-dev --help: setup installs dependencies, start runs the backend and frontend development servers, stop stops local services" src=".github/assets/cli-terminal.png" width="100%">
</p>

Open <http://localhost:3000>. The backend is at <http://localhost:8000> and GraphQL at <http://localhost:8000/graphql>. In demo mode, **Continue with Open Media** signs you in as the bundled demo user without contacting Open Media ([`docs/QUICKSTART.md`](docs/QUICKSTART.md)); set `DEMO_MODE=1` to force it. You can also open the repo in VS Code or Cursor and choose **Reopen in Container**.

<details>
<summary><strong>Environment variables</strong></summary>
<br>

Create a `.env` file in the project root (see `.env.example`). Common entries:

```env
SUPABASE_URL=your_supabase_url
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key
OPENAI_API_KEY=your_openai_api_key            # optional local-dev fallback; users normally add their own key in Account settings
AI_MODEL=gpt-4o-mini
VOICE_AGENT_MODEL=gpt-4o-mini
VOICE_AGENT_TTS_MODEL=tts-1
VOICE_AGENT_TTS_VOICE=nova
VOICE_REALTIME_ENABLED=false                          # near-instant speech-to-speech (WebRTC); costs more than tts-1
VOICE_REALTIME_MODEL=gpt-4o-realtime-preview          # realtime voices differ from TTS (no `nova`)
VOICE_REALTIME_VOICE=shimmer
VOICE_REALTIME_ALLOW_GUESTS=false                     # guests are blocked from realtime by default (cost)
MANIFEST_AGENT_LOOP_SECRET=shared_internal_secret     # optional; internal agent-loop routes
MANIFEST_GITHUB_REPO=Manifest-Startup/Manifest        # optional; internal feedback issue sync
MANIFEST_GITHUB_TOKEN=your_github_token               # optional; also files people's reportFeedback issues (ADR 0019)
POSTHOG_API_KEY=your_posthog_api_key                  # optional; analytics
SESSION_SECRET=replace_this_with_a_long_random_secret_for_non_demo_auth
GOOGLE_API_KEY=                                       # optional; Pitch Reel video (Gemini)
```

Frontend analytics keys (when used): `REACT_APP_PUBLIC_POSTHOG_KEY`, `REACT_APP_PUBLIC_POSTHOG_HOST`. GraphQL URL override: `REACT_APP_GRAPHQL_URL` (default `/graphql`).

**Surveys** (`/research` for visitors, `/feedback/survey` when signed in) store responses in Postgres (`survey_responses`); apply the migrations in `supabase/migrations/`. See [`docs/customer-research-surveys.md`](docs/customer-research-surveys.md).

</details>

<details>
<summary><strong>Connect an AI client with the MCP server</strong></summary>
<br>

The MCP package lives in [`mcp_server/`](mcp_server/README.md). It is not published on PyPI yet, so install it from this repository and point it at a running backend (the default is `http://localhost:8000`):

```bash
python3 -m pip install ./mcp_server
export MANIFEST_API_URL="http://localhost:8000"
export MANIFEST_API_TOKEN="your-api-token"
manifest-mcp
```

Client configuration examples are in [`mcp_server/README.md`](mcp_server/README.md).

</details>

## Command line

`manifest` does everything you can do in the app from a terminal: every GraphQL query and mutation is a command, generated from the schema, plus API keys, privacy and data requests.

```bash
pip install -e mcp_server        # installs `manifest` (and the MCP server)
manifest login                   # approve this computer in the browser (Open Media sign-in)
manifest ideas
manifest create-idea --title "Lawn robots"
manifest commands --search idea  # list every command
```

Sessions last 30 days and show up under Account → Security, where you can revoke them. See [docs/CLI.md](docs/CLI.md).

## How it works

```text
Browser, desktop app, iPhone            Claude · ChatGPT · Codex · Cursor · Gemini
        │                                            │  agent plugin · MCP
        ▼                                            ▼
Cloudflare Worker  (serves the app, proxies the API, public MCP endpoint)
        │
        ▼
FastAPI + Strawberry GraphQL on Render ──► OpenAI, on each person's own key
        │                              └─► OpenAlex · Hacker News · GitHub · Wikipedia (sources)
        ▼
Supabase / PostgreSQL   (or in-memory demo mode locally)
```

| Layer | Technologies |
| --- | --- |
| Web app | React 19, TypeScript, Vite, Tailwind CSS, Apollo Client 4, Socket.IO |
| API | Python 3.11+, FastAPI, Strawberry GraphQL, Socket.IO |
| Edge | Cloudflare Workers (static assets, API proxy, MCP) |
| Data | Supabase / PostgreSQL, with an in-memory demo mode |
| Apps | Installable web app (Mac, Windows, Linux, Android); SwiftUI and Expo apps for iPhone |
| Agents | MCP server, `manifest` CLI and the agent plugin, generated from the GraphQL schema |
| Sign-in | Open Media (passkey, email link or password) |

<details>
<summary><strong>Repository layout and app routes</strong></summary>
<br>

```text
├── backend/           # FastAPI + Strawberry GraphQL API
│   └── app/
│       ├── routes/ graphql/ middleware/   # API layer: HTTP in, call a service
│       ├── services/<domain>/             # business logic: ai, canvas, documents, ideas,
│       │                                  #   pitch_reels, social, voice, identity, compliance, …
│       ├── auth/ security/                # sessions, cookies, permissions
│       ├── db/                            # Postgres / Supabase access
│       └── utils/ prompts/ assets/        # logger, prompt files, bundled assets
├── frontend/          # React + Vite app, one folder per feature in src/features/
├── deploy/cloudflare/ # Edge Worker: serves the app, proxies the API, hosts /mcp
├── mcp_server/        # MCP server and the `manifest` CLI
├── agent-plugin/      # Plugin for Claude, Codex, Cursor, Gemini and others
├── extensions/ skills/# Editor extension and agent skills
├── ios/               # Native SwiftUI app
├── mobile/            # Expo app for iPhone (EAS, TestFlight)
├── supabase/          # Database migrations
├── scripts/           # check.py (local checks), codegraph/ (code map), generators
├── tests/             # tooling, load and production smoke tests
├── src/manifest_dev/  # manifest-dev CLI (pip install -e .)
└── docs/              # Guides, API, security and legal templates
```

| Area | Path | Notes |
| --- | --- | --- |
| Home | `/` | What Manifest does; try an idea without signing up |
| How it works | `/learn-more` | The steps, each optional |
| Pricing | `/pricing` | Free; AI runs on your own agent or OpenAI key |
| Download | `/download` | Install the app, or join the iPhone beta |
| Ideas | `/ideas`, `/ideas/:id/:aspect` | Your workspace |
| Notes | `/notes` | Dictated and typed notes |
| Pitch shorts | `/pitch-reels` | Short-video feed (`/shorts`, `/pitch-shorts` and `/discover` lead here) |
| Messages | `/messages` | Inbox and threads |
| Account | `/account`, `/account/billing` | Profile, AI key, GitHub, privacy, security (`/portfolio` leads here) |
| Sign in | `/login` (`/auth` and `/signup` lead here) | Continue with Open Media, or try without an account |
| Docs | `/docs`, `/docs/guide`, `/docs/api`, `/developers` | Guides, API and agent docs |
| Company | `/company`, `/contact` | Anyfound, Inc. and how to reach us |
| Legal | `/legal/terms`, `/legal/privacy`, `/privacy` | Terms, policy and your privacy controls |

Architecture notes: [`ARCHITECTURE.md`](ARCHITECTURE.md), [`docs/ARCHITECTURE_REFERENCE.md`](docs/ARCHITECTURE_REFERENCE.md) and [`AGENTS.md`](AGENTS.md).

</details>

<details>
<summary><strong>Internal quality loops</strong></summary>
<br>

Operations automation, not end-user features:

- **Website audit loop**: [`docs/WEBSITE_ISSUE_SYNC.md`](docs/WEBSITE_ISSUE_SYNC.md)
- **Survey feedback loop**: [`docs/SURVEY_FEEDBACK_OPS.md`](docs/SURVEY_FEEDBACK_OPS.md)
- **Autopilot**: an hourly loop that implements one issue per run and opens pull requests into the protected `autopilot` branch, never `main`. A human promotes changes to `main`. See [`docs/AUTOPILOT.md`](docs/AUTOPILOT.md).

</details>

## Honest status

Manifest is **live** at [manifeststartup.com](https://manifeststartup.com) and free to use. Try it as a guest, and continue with Open Media to keep your work. It is a young product: expect rough edges, and please [open an issue](https://github.com/Manifest-Startup/Manifest/issues) when you hit one.

- Everything Manifest writes is a **draft**, a starting point and not legal, financial or investment advice. Patent notes need professional review.
- **Contribution records are records, not investments.** Manifest does not offer investing, SAFEs or crowdfunding.
- **Builders join ideas by invitation**; browsing ideas to join isn't built yet. Market research, finding people and drafting outreach are early and run through your AI assistant.
- AI features run on **each person's own Claude Code or Codex** (no key, through `manifest bridge`) or **their own OpenAI key** (Account → AI). Pitch short video needs a Google GenAI key on the server.
- The MCP package installs from this repository; it is not on PyPI yet.
- This public repository started from a cleaned snapshot on 2026-11-14; earlier private history (which held customer data and company records) is not published. Releases up to v2.51.2 were published under MIT and stay MIT.

## Documentation

| Document | What it covers |
| --- | --- |
| [Docs hub](docs/README.md) | Every maintained guide |
| [Quick start](docs/QUICKSTART.md) | Local setup in detail |
| [API](docs/API.md) | REST and GraphQL |
| [Agent plugin](agent-plugin/README.md) · [MCP server](mcp_server/README.md) | Using Manifest from AI assistants |
| [CLI](docs/CLI.md) | The `manifest` command line |
| [Desktop app](docs/DESKTOP_APP.md) | How the installed app stays the same as the website |
| [Product vision](docs/PRODUCT_VISION.md) · [Brand and messaging](docs/brand/BRAND_AND_MESSAGING.md) | What Manifest is for, and how we talk about it |

## Contributing

Contributions are welcome. Start with [`CONTRIBUTING.md`](CONTRIBUTING.md): it covers setup, the one local check command (`python3 scripts/check.py`) and how pull requests are reviewed. Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md). Report security problems privately as described in [`SECURITY.md`](SECURITY.md), never in a public issue.

## Can I use Manifest commercially?

Yes. The AGPL-3.0 allows commercial use, including selling or hosting Manifest. If you do:

- **Share your changes.** If you modify Manifest and give it to others, or let people use it over a network, offer them the full source of your version under the AGPL.
- **Keep the attribution.** Show `Based on Manifest (https://github.com/Manifest-Startup/Manifest) by Mihir Kavishwar.` in your About or credits screen, footer or equivalent, and in your documentation.
- **Use your own name and logo** for a fork or hosted version (see [TRADEMARKS.md](TRADEMARKS.md)).

The MCP server, agent plugin, extensions and skills are Apache-2.0, so you can embed them in closed-source products too. Using the hosted service at manifeststartup.com, its API or its MCP endpoint from your own software creates no license obligations.

## Cite Manifest

If you use Manifest in research or build on it, please cite it. GitHub shows a "Cite this repository" button built from [`CITATION.cff`](CITATION.cff):

> Kavishwar, M. *Manifest* [Computer software]. https://github.com/Manifest-Startup/Manifest

## License

© 2026 Anyfound, Inc. Manifest is free and open source software:

- **Core app and server** (everything not listed below): [GNU AGPL-3.0-only](LICENSE). You can use, change and sell it. If you distribute it or run a modified version as a service, share your source under the same license.
- **Agent-facing packages** ([`mcp_server/`](mcp_server/), [`agent-plugin/`](agent-plugin/), [`extensions/`](extensions/), [`skills/`](skills/)): [Apache-2.0](mcp_server/LICENSE), so they can go into any project.
- **Docs and research writing** ([`docs/`](docs/)): [CC BY 4.0](docs/LICENSE.md). Code samples in the docs follow the license of the code they belong to.

Two additional terms (allowed by AGPL section 7) are in [NOTICE](NOTICE): keep the attribution line `Based on Manifest (https://github.com/Manifest-Startup/Manifest) by Mihir Kavishwar.` in your interface and docs, and use your own name and logo for forks and hosted versions ([TRADEMARKS.md](TRADEMARKS.md)). Using the hosted service, the API or the MCP server is not affected by any of this. Releases up to v2.51.2 remain under the MIT License. Contributions are accepted under [CLA.md](CLA.md).

<p align="center">
  <br>
  <sub><strong>Manifest</strong> · Start with a thought. See where it takes you.<br>Made by <a href="https://manifeststartup.com/company">Anyfound, Inc.</a></sub>
</p>
