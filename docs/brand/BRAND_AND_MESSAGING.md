# Manifest brand and messaging

The source of truth for how Manifest describes itself. Copy in the web app comes from
`frontend/src/features/marketing/brand.ts`; this document explains it and records which claims
are true today. Source brief: [`MESSAGING_BRIEF.md`](MESSAGING_BRIEF.md).

## Names

| Name | What it is | Where it appears |
|---|---|---|
| **Manifest** | The product brand | Everywhere a person meets the product: pages, app, metadata, assistants |
| **Anyfound, Inc.** | The parent company's registered legal name (incorporated January 1, 2027), capital A | Copyright lines (`© YEAR Anyfound, Inc.`), `NOTICE` files, the CLA, legal templates, package and image metadata, `Organization` structured data, the company page heading, voice persona intro |
| **anyfound** | The parent company's brand, always lowercase, also at the start of a sentence | Marketing copy that mentions the company without its legal suffix |
| ~~Manifest Startup~~, ~~Manifest, Inc.~~ | Old names; not used | Internal identifiers only: the `Manifest-Startup` GitHub org login, the iOS target and the App Store app name |

Internal identifiers stay as they are: the `manifest` plugin id, `X-Manifest-*` headers,
`manifest_sk_` keys, `MANIFEST_*` settings, the vault's `Manifest/` folder, the GitHub org and
the domain.

## Core message

- **Tagline (emotional invitation):** Start with a thought. See where it takes you.
- **Functional benefit:** Find out whether an idea is worth pursuing before you commit real time or money.
- **Philosophy:** You shouldn’t have to become an entrepreneur to be an innovator.
- **Mission:** To make bringing an idea to life almost as easy as having one.
- **Primary action:** Explore an idea. (Signed in: Open your ideas.)

## What was wrong with the old positioning

1. "Turn your idea into a plan" / "investor-ready" assumed everyone wants to start a company and raise money. Most people with an idea want to know if it is worth it first.
2. It spoke only to founders. Builders and investors had no reason to read on.
3. It led with document types (canvas, deck, PRD, patent) instead of the outcome a person wants.
4. Several public statements overreached: "legal documents" (structured data), "investable plan", "collaborate with investors". None of these is a feature today.
5. Stopping was never presented as a good outcome, so the product read as a funnel toward incorporation.

## Messaging hierarchy

| Level | Message | Used in |
|---|---|---|
| 1. Invitation | Start with a thought. See where it takes you. | Hero, social image, page titles |
| 2. Benefit | See what already exists, understand its potential and find your next step, without committing to starting a business. | Hero subhead, meta description |
| 3. How | Thought → Discovery → Research → Talk to people (early) → Collaborate → Build. Each step is optional. | "How it works" section |
| 4. Proof | Sources shown, drafts labelled, private by default, your own OpenAI key, open source. | Bento, fine print, principles |
| 5. Vision | Ideas, skills and capital finding each other; innovation you can follow, not just a pitch. | Personas, How it works page, closing |

## Value propositions by persona

| Persona | Pain | Promise | Status |
|---|---|---|---|
| Innovators: people with an idea | "I don't know if it's worth my time or money." | Explore its potential: what exists, how it could work, what to do next. | Available |
| Builders: people with skills | "Finding the right idea and the right people is hard." | Join an idea you're invited to and see its research and history before you commit. | Invitations available; browsing ideas to join is not built |
| Investors: people who back early ideas | "It's hard to see real progress behind a pitch." | Follow how an idea's thinking and work evolve. | Tracking only; discovery not built. Never imply investing is available |

## Claims register

Every public claim must sit in the first table. Check the code before moving anything up.

**Verified (may be stated plainly)**

| Claim | Evidence |
|---|---|
| Similar ideas and competitors, with sources | `similar_ideas` document; `ideaLandscape` (App Store and reviews, SEC EDGAR filings and revenue, USAspending, Hacker News, GitHub, npm, OpenAlex, ClinicalTrials.gov, openFDA, Federal Register, Wikipedia and its page views, Wayback Machine; US Census and European Patent Office patents when their keys are set) |
| First drafts: business model canvas, pitch deck (PPTX export), product requirements, patent notes | Five document types in the backend |
| Drafts update as the idea changes, with versions | Regeneration on description save (throttled); idea versions |
| Invite collaborators as editors, commenters or viewers | Collaboration roles; live co-editing |
| Private until you share | `is_published` defaults to false |
| Your own OpenAI key, no markup | BYOK in `services/ai/credentials.py`; pricing page |
| Free and open source (AGPL-3.0) | Licence, public repo |
| Start a GitHub repository from an idea | GitHub connector (PAT) |
| Use it from Claude, ChatGPT, Codex, VS Code, Cursor, Gemini | MCP server and agent plugin |
| Mac, Windows, Linux app; iPhone beta | PWA install; TestFlight |

**Early (state with a qualifier such as "early" or "via your AI assistant")**

| Claim | Reality |
|---|---|
| Find people to talk to and draft outreach | `researchMarket`, `findProspects`, `draftOutreach`: agent, plugin and MCP only, no web UI |
| Builders join ideas | By invitation only |

**Not available (never claim)**

Assumption or experiment tracking; idea comments; browsing ideas to join; investor discovery,
investments, SAFEs or crowdfunding; "investor-ready" or "investable"; verified or proven demand;
legal documents or legal advice; customer counts, testimonials, partnerships; "first" or "only".

**Removed from public copy in this change:** "legal documents" (structured data), "investable
plan" and "founder" framing in titles and metadata, "collaborate with investors", the "Readiness
72%" mock, "Assumption to test", "market brief".

## Before and after

| Where | Before | After |
|---|---|---|
| Page title | Manifest — Turn your idea into a plan | Manifest — Start with a thought. See where it takes you. |
| Hero | Turn your idea into a plan. | Start with a thought. See where it takes you. |
| Meta description | Manifest helps founders turn startup ideas into structured business plans… | Manifest helps you explore an idea before committing to it: see what already exists, get first drafts of how it could work, and decide your next step. |
| Structured data | …business models, pitch decks, patents, and legal documents | …similar ideas and competitors with sources, and first drafts… (no legal documents) |
| /learn-more | From a rough idea to an investable plan | You shouldn’t have to become an entrepreneur to be an innovator. |
| Voice assistant | turns a rough startup idea into an investable plan | helps people explore an idea before committing to it; separates assumptions from evidence; never pushes anyone to start a company |

## Competitive landscape (December 2026 research)

Verified: Buildpad (closest; "turn your idea into a business", paid tiers), PickFu (paid polls of
real respondents), Prelaunch (refundable deposits), Wefunder, Republic and StartEngine (regulated
Reg CF crowdfunding), OpenVC (investor directory), Visible (investor updates). Adjacent: IdeaProof,
ValidatorAI, DimeADozen, Listen Labs, Great Question, YC Co-Founder Matching. Unverified: Axen,
e4e; FishTank partly verified.

**Hypothesis, not a claim:** no tool carries one idea's record from first thought through
research, collaborators and building to the people who might back it. Test before saying it.

## Gaps and experiments

1. **Measurement:** no UTM capture, so channel experiments can't be read. Add UTM capture to `landing_cta_clicked` and `idea_created` first.
2. **Headline test:** the current tagline against "Find out if your idea is worth it" (benefit-led). Metric: guest session start rate.
3. **Persona entry points:** a "Have the skills?" path is only worth testing once browsing ideas to join exists.
4. **Qualification:** the 0–100 qualification at `/ideas/qualify` exists but nothing links to it. A "How strong is this idea?" entry point could be the first post-thought step.
5. **Assumption tracking:** the copy talks about evidence; a light "assumptions vs evidence" list on an idea would make that true in the product.

## Regulatory, privacy and architecture notes

- **Securities:** investor-facing copy must not suggest that investing, raising or returns are available. Any future investing feature (Reg CF, SAFEs, introductions for compensation) needs legal review before copy is written.
- **Recognition is not ownership:** an idea's history shows who contributed; it does not create patent rights, equity or a right to be paid. Keep this sentence wherever contribution is mentioned.
- **AI drafts:** every page that mentions drafts carries "not legal, financial or investment advice".
- **Privacy:** analytics and outreach stay off until consent (privacy popup). Ideas are private by default.
- **Company name:** Anyfound, Inc. is the parent company and copyright holder. The Terms and Privacy Policy don't yet name the contracting entity; counsel should add Anyfound, Inc. as the provider.

## Where the copy lives

- Web: `frontend/src/features/marketing/brand.ts` (names, tagline, CTAs, personas), the landing (`PitchPageContent.tsx`), How it works (`LearnMorePage.tsx`), Download, and the shared `MarketingShell`.
- Pre-render and crawlers: `frontend/index.html`, `public/spa-shell-bootstrap.js`, `public/llms.txt`, `public/structured-data.jsonl`, `deploy/cloudflare/src/edge.mjs` (`ROUTE_SHELLS`).
- Agents: `backend/app/services/web/agent_content.py` (`/index.md`, `/about.md`, `/contact.md`).
- Assistants: `backend/app/services/voice/live/bot.py`, `backend/app/services/voice/agent.py`.
