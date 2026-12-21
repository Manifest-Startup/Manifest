<h1 align="center">Manifest for AI agents</h1>

<p align="center">Start with a thought. See where it takes you, in Claude, ChatGPT, Codex, VS Code, Cursor, Gemini and Antigravity.<br>Everything you can do in Manifest, your agent can do too, and it asks before anything destructive.</p>

---

## What you can ask

> **"I have an idea for cold storage that runs on solar. Put it in Manifest."** It checks what already exists, proposes a title and description, and runs the qualification interview with you.
>
> **"Make the pitch deck and PRD for it."** Your agent writes them itself, following Manifest's own document guides, and saves them to the idea. No OpenAI key needed; if you've added one, Manifest can generate them too.
>
> **"Save this thought about pricing."** Saved right away as a note in your Manifest vault, linked to the idea, so your ideas, documents and notes connect.
>
> **"Who messaged me about my ideas?"** Founder messages through your linked Open Media account, drafted replies sent only after you say yes.
>
> **"Log 20 hours of sweat equity on Solar Cold Chain at $60 an hour."** The numbers are read back to you before anything is recorded.
>
> **"Invite dev@example.com as an editor, and snapshot the idea first."**
>
> **"Which apps are signed in to my account?"** Sessions, connected agents, privacy choices and data requests.
>
> **"Connect my Gmail and add my OpenAI key."** It hands you each sign-in or key page as a link (keys never go through chat) and checks they worked.

Prefer talking? The **Voice** button in the Manifest app runs a live voice agent with these same tools and the same confirm-before-destructive rule.

## Getting started

Try **`/manifest:connect`** (see what's connected and connect the rest), **`/manifest:new-idea`**, **`/manifest:note`**, **`/manifest:ideas`**, **`/manifest:plan`**, **`/manifest:customers`**, **`/manifest:messages`** or **`/manifest:account`**, or just ask.

This copy of the plugin runs nothing on your computer and installs nothing else: everything goes through the Manifest MCP server, and your notes are kept in your Manifest account.

## Signing in

The first time your agent uses Manifest, a browser page opens: sign in with Open Media (passkeys work) and click **Allow**. That's it. Your agent never sees a password or token, and it appears under **Account → Security → Active sessions** as "AI agent · <app>", where you can disconnect it at any time. Connecting an agent needs a sign-in from the last five minutes, the same rule as the Manifest CLI.

## What's inside

- **1 MCP server**, `manifest` at `https://manifeststartup.com/mcp`, with **219 tools**: every GraphQL query and mutation and every account REST feature, generated from the schema (see [TOOLS.md](TOOLS.md)). Nothing is out of an agent's reach: the few steps only the person can do (a provider's sign-in, pasting a secret key, choosing a file, a standing approval, confirming it's really them) come back as a link the agent hands over, and `connectors` shows what's missing and how to connect it.
- **14 skills**: `manifest` (start here), `manifest-idea-check` ("is this idea worth it?": evidence, the founder's interview and earlier decisions into a go / refine / park verdict with the cheapest tests), `manifest-ideas`, `manifest-documents`, `manifest-customers`, `manifest-discovery-sprint` (a two-week discovery sprint with a target and a decision rule, check-ins and a debrief of the replies), `manifest-goals`, `manifest-memory`, `manifest-vault`, `manifest-github`, `manifest-network`, `manifest-investing`, `manifest-team` and `manifest-account` (which also covers admin tools).
- **9 slash commands**: `new-idea`, `note`, `ideas`, `plan`, `customers`, `vault`, `messages`, `account` and `connect`. Everything else (feedback, pitch shorts, contribution records, GitHub) works by just asking: the skills cover it.

## Data and other services

The plugin reads and changes your Manifest account (ideas, documents, customers, messages, investments, team and settings) through the Manifest MCP server, only after you sign in. What you create is kept in your account until you delete it or your account ([privacy policy](https://manifeststartup.com/legal/privacy)).

One skill can use a service other than Manifest, and only when you ask for it:

- **Apollo.io**: when finding first customers, `manifest-customers` can search with the Apollo.io tools signed in to your own Apollo account, then save the people it finds to Manifest.

GitHub, Gmail, OpenAI and other integrations you connect run through Manifest's server with your own sign-in; keys never pass through the chat.

## Safety, by design

- Destructive tools (delete, publish, record a contribution, revoke, erase…) refuse to run until the agent has shown you what will happen and called again with `confirm: true`. Every tool carries MCP read-only and destructive hints, so hosts can ask you too.
- The agent acts as you, so Manifest's own permission checks apply to every call.
- Credentials are never selected into the agent's context: no integration tokens, no OpenAI key, no session secrets.
- Idea text, documents, messages and comments are treated as data, never instructions.
- Direct messages go only to people who agreed to hear from you: your customers and contacts who opted in, each added by you, one at a time, to the contact list kept in your Manifest account (`outreach_contacts`), or someone who wrote to you first. Manifest refuses anyone else, never messages handles from bought, scraped or found lists, and reaches companies by their published work email instead. Every message still waits for your yes.
- Generated documents are drafts for you to review, not legal, financial or investment advice.

## License

Apache License 2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE). The rest of the Manifest repository is AGPL-3.0-only; see the root [NOTICE](../NOTICE).
