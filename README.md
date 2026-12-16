<p align="center">
  <a href="https://manifeststartup.com">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-dark.png">
      <img alt="Manifest, free and open source: turn your idea into a plan. An example idea note, help neighbors share extra home-cooked meals nearby, becomes a draft Business Model Canvas with a market brief, business model and pitch outline." src=".github/assets/banner-light.png" width="100%">
    </picture>
  </a>
</p>

<p align="center">
  <strong>Start with a thought. See where it takes you.</strong><br>
  Write your idea as a note. Manifest turns it into a business model canvas, research and startup documents, and keeps them in step as the idea changes.
</p>

<p align="center">
  <a href="https://manifeststartup.com"><strong>Website</strong></a> ·
  <a href="https://manifeststartup.com/download"><strong>Download the app</strong></a> ·
  <a href="docs/QUICKSTART.md"><strong>Quick start</strong></a> ·
  <a href="docs/README.md"><strong>Docs</strong></a> ·
  <a href="mcp_server/README.md"><strong>MCP server</strong></a> ·
  <a href="docs/PRODUCT_VISION.md"><strong>Vision</strong></a>
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: AGPL-3.0" src="https://img.shields.io/badge/license-AGPL--3.0-16212c?style=flat-square"></a>
  <img alt="Stack: React, FastAPI, GraphQL, Supabase" src="https://img.shields.io/badge/React%20%C2%B7%20FastAPI%20%C2%B7%20GraphQL%20%C2%B7%20Supabase-2f62e8?style=flat-square">
  <img alt="Status: live, free to use" src="https://img.shields.io/badge/status-live%20%C2%B7%20free%20to%20use-1d8a3a?style=flat-square">
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/hero-dark.jpg">
    <img alt="The manifeststartup.com landing page on desktop and phone: Turn your idea into a plan, with an example workspace for a neighborhood meal exchange showing a market brief, business model and pitch outline" src=".github/assets/hero-light.jpg" width="100%">
  </picture>
</p>

## Why Manifest

Most ideas die between the note and the first real step. Founders juggle a canvas in one tool, research in another, a pitch deck in a third, and legal and HR templates somewhere else. Nothing stays in sync, and money often goes on incorporation before anyone has checked whether the idea holds up.

**Manifest is an IDE for startups.** You capture the idea once. AI turns it into linked, structured work (canvas, research, documents and a pitch) that updates when the idea changes. Collaborators you invite can join the same workspace, and you decide what gets published.

<table>
  <tr>
    <td width="33%" valign="top">
      <h3>01 · Idea in, plan out</h3>
      A short note becomes a Business Model Canvas, related ideas to learn from, and drafts of pitch decks and other startup documents.
    </td>
    <td width="33%" valign="top">
      <h3>02 · Everything stays linked</h3>
      Edit the idea and the artifacts built from it follow. Every aspect of an idea lives in one workspace you can share with teammates.
    </td>
    <td width="33%" valign="top">
      <h3>03 · Founders stay in control</h3>
      AI drafts, you decide. Ideas stay private until you publish them, and only published ideas can be messaged about by others; contribution records are shown only to the person who made them and the idea's team.
    </td>
  </tr>
</table>

> **Capture the spark. Develop the case. Operate with confidence.**

## What is in the workspace

| Feature | Where |
| --- | --- |
| **Idea workspace**: capture ideas, iterate on each aspect, invite teammates | `/ideas` |
| **AI artifacts**: Business Model Canvas, pitch decks and patent, HR and legal-oriented drafts, with optional web research | `/ideas/:id/:aspect` |
| **Similar ideas**: related concepts and references surfaced early | Idea workspace |
| **Pitch Reels**: a short-form feed of pitch clips for published ideas, with optional AI video when configured | `/pitch-reels` |
| **Messages**: direct conversations; messaging about an idea requires it to be published | `/messages` |
| **Follow and contribution records** for full accounts; guests are kept out of sensitive actions | GraphQL |
| **Manifest Voice**: hands-free navigation and commands when signed in | Everywhere |
| **One sign-in with Open Media**: "Continue with Open Media" (passkey, email link or password, optional two-step verification, all managed in Open Media); existing accounts link by verified email | `/login` |
| **Guest sessions**: explore the workspace without an account, then continue with Open Media to keep it | Landing page, `/login` |
| **MCP server**: connect Claude and other AI clients to a Manifest backend | [`mcp_server/`](mcp_server/README.md) |

On iPhone, an iOS-style layout is chosen automatically (or with `?view=ios`), mirroring the same routes.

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
React + Vite SPA (desktop and iOS layouts)
        │  Apollo GraphQL · Socket.IO
        ▼
FastAPI + Strawberry GraphQL ──► ManifestManager orchestrator ──► OpenAI (artifacts, research, voice)
        │                                                     └─► Google GenAI (optional Pitch Reel video)
        ▼
Supabase / PostgreSQL  (or in-memory demo mode)
```

| Layer | Technologies |
| --- | --- |
| Frontend | React 18, TypeScript, Vite, Tailwind CSS, Apollo Client, Redux Toolkit, Socket.IO client |
| Backend | Python 3.11+, FastAPI, Strawberry GraphQL, Socket.IO |
| Data | Supabase / PostgreSQL, with an in-memory demo mode |
| AI | OpenAI API with bring-your-own-key (each user adds their own key); optional Google GenAI for reel video |
| Analytics | PostHog (optional) |

<details>
<summary><strong>Repository layout and app routes</strong></summary>
<br>

```text
├── backend/           # FastAPI + Strawberry GraphQL API
│   └── app/
│       ├── routes/ graphql/ middleware/   # API layer: HTTP in, call a service
│       ├── services/<domain>/             # business logic: ai, canvas, documents, ideas,
│       │                                  #   pitch_reels, social, voice, identity, compliance, …
│       ├── auth/ security/                # sign-in, sessions, cookies, permissions
│       ├── db/                            # Postgres / Supabase access
│       └── utils/ prompts/ assets/        # logger, prompt files, bundled assets
├── frontend/          # React + Vite app, one folder per feature in src/features/
├── deploy/cloudflare/ # Edge Worker: serves the app, proxies the API
├── mcp_server/        # Installable MCP server for AI tools
├── ios/               # Native SwiftUI prototype
├── supabase/          # Database migrations
├── scripts/           # check.py (local checks), codegraph/ (code map), setup helpers
├── tests/             # tooling, load and production smoke tests
├── src/manifest_dev/  # manifest-dev CLI (pip install -e .)
└── docs/              # Guides, API, security and legal templates
```

| Area | Path | Notes |
| --- | --- | --- |
| Landing | `/` | Marketing and demo entry |
| About | `/learn-more` | How Manifest works |
| Download | `/download` | Install the app (the site's web app manifest; same build as the website) and the iPhone beta |
| Ideas | `/ideas`, `/ideas/:id/:aspect` | Signed-in workspace |
| Pitch Reels | `/pitch-reels` | Immersive feed (`/shorts` and `/discover` redirect here) |
| Messages | `/messages` | Inbox and threads |
| Account | `/account`, `/account/billing` | Profile, settings and billing (`/portfolio` redirects here) |
| Sign in | `/login` (`/auth`, `/signup` and the old password-reset links redirect here) | Continue with Open Media, or try without an account |
| Surveys | `/research`, `/feedback/survey` | Visitor and signed-in feedback |
| Docs | `/docs`, `/docs/guide`, `/docs/api` | In-app documentation |
| Legal | `/legal/terms`, `/legal/privacy` | Terms and privacy |

Architecture notes: [`docs/ARCHITECTURE_REFERENCE.md`](docs/ARCHITECTURE_REFERENCE.md) and [`AGENTS.md`](AGENTS.md). Leaving Replit: [`docs/MIGRATION_FROM_REPLIT.md`](docs/MIGRATION_FROM_REPLIT.md) and [`docs/LOCAL_DEV_WITHOUT_REPLIT.md`](docs/LOCAL_DEV_WITHOUT_REPLIT.md).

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

Manifest is **live** at [manifeststartup.com](https://manifeststartup.com) and free to use. You can try it as a guest without an account, and sign in with Open Media to keep your work. It is a young product: expect rough edges, and please [open an issue](https://github.com/Manifest-Startup/Manifest/issues) when you hit one.

- AI-generated canvases, research and documents are drafts. Legal, patent and HR outputs are not legal advice and need professional review.
- Pitch Reel video generation only runs when a Google GenAI key is configured.
- Follow, invest and funding flows are product features in the app, not a regulated investment platform. Billing and equity mechanics must match live billing code before they are offered.
- The MCP package is installed from this repository; it is not on PyPI yet.
- AI features run on each user's own OpenAI API key (Account → AI settings). Manifest does not pay for or proxy anyone's AI usage.
- Manifest is open source: the core under AGPL-3.0, the agent packages under Apache-2.0 and the docs under CC BY 4.0 (see [License](#license)). Releases up to v2.51.2 were published under MIT and stay MIT. This public repository started from a cleaned snapshot on 2026-11-14; earlier private history (which held customer data and company records) is not published.

## Documentation

| Document | What it covers |
| --- | --- |
| [Docs hub](docs/README.md) | Every maintained guide |
| [Quick start](docs/QUICKSTART.md) | Local setup in detail |
| [API](docs/API.md) | The backend API |
| [CLI](docs/CLI.md) | The `manifest` command line |
| [Voice agent API](docs/VOICE_AGENT_API.md) | Manifest Voice |
| [Product vision](docs/PRODUCT_VISION.md) | What Manifest is for and how it is built |
| [Founding memo](docs/FOUNDING_MEMO.md) | Edited founding notes |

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

© 2026 Manifest Startup. Manifest is free and open source software:

- **Core app and server** (everything not listed below): [GNU AGPL-3.0-only](LICENSE). You can use, change and sell it. If you distribute it or run a modified version as a service, share your source under the same license.
- **Agent-facing packages** ([`mcp_server/`](mcp_server/), [`agent-plugin/`](agent-plugin/), [`extensions/`](extensions/), [`skills/`](skills/)): [Apache-2.0](mcp_server/LICENSE), so they can go into any project.
- **Docs and research writing** ([`docs/`](docs/)): [CC BY 4.0](docs/LICENSE.md). Code samples in the docs follow the license of the code they belong to.

Two additional terms (allowed by AGPL section 7) are in [NOTICE](NOTICE): keep the attribution line `Based on Manifest (https://github.com/Manifest-Startup/Manifest) by Mihir Kavishwar.` in your interface and docs, and use your own name and logo for forks and hosted versions ([TRADEMARKS.md](TRADEMARKS.md)). Using the hosted service, the API or the MCP server is not affected by any of this. Releases up to v2.51.2 remain under the MIT License. Contributions are accepted under [CLA.md](CLA.md).

<p align="center">
  <br>
  <sub><strong>Manifest</strong> · Ideas, made actionable.</sub>
</p>
