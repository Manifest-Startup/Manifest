# Architecture decision records

Short records of decisions that shape Manifest's architecture, in Michael Nygard's format (Status, Context, Decision, Consequences).

- Naming: `NNNN-short-title.md`, numbered in order. Never renumber; supersede an old record with a new one and link both ways.
- [0001 — Open Media for Messages and Pitch Shorts](0001-open-media-for-messages-and-pitch-shorts.md)
- [0002 — Open Media is Manifest's only sign-in](0002-open-media-is-the-only-sign-in.md)
- [0003 — The Manifest CLI signs in through the browser and is generated from the schema](0003-manifest-cli-browser-login.md)
- [0004 — Agents get everything through one plugin, generated from the schema](0004-agents-get-everything-through-one-plugin.md)
- [0005 — The person's agent writes documents, and keeps a local vault](0005-agents-write-documents-and-keep-a-local-vault.md)
- [0006 — Every idea grows a cited knowledge graph](0006-every-idea-grows-a-cited-knowledge-graph.md)
- [0007 — The vault syncs with your account, like iCloud Drive or OneDrive](0007-the-vault-syncs-with-your-account.md)
- [0008 — Shared notes are edited live together, like Google Docs](0008-shared-notes-are-edited-live-together.md)
- [0009 — The knowledge graph is a model of the idea, not a word cloud](0009-the-knowledge-graph-is-a-model-of-the-idea.md)
- [0010 — Sources are highlighted in the note; the graph stays in the background](0010-sources-are-highlighted-in-the-note.md)
- [0011 — Ideas can live in a local vault folder; the account is opt-in Cloud sync](0011-ideas-live-in-a-local-vault-folder.md)
- [0012 — A vault syncs with the account; every idea keeps a version history in the folder](0012-a-vault-syncs-with-the-account.md)
- [0013 — Voice runs on Pipecat, with every Manifest tool](0013-voice-runs-on-pipecat.md)
- [0014 — Voice is fast, dictates into the note, and can be any agent's voice](0014-voice-is-fast-dictates-and-relays.md)
- [0015 — Shared notes highlight statements that contradict each other](0015-shared-notes-highlight-contradictions.md)
- [0016 — Your own GitHub, connected once and controlled from everywhere](0016-your-github-in-manifest.md)
- [0017 — Voice with your own agent feels instant, and you can talk over it](0017-voice-feels-instant.md)
- [0018 — From an idea to first customers, in the conversation](0018-from-an-idea-to-first-customers.md)
- [0019 — Feedback said to Manifest becomes one GitHub issue, with everyone who asked counted](0019-feedback-becomes-github-issues.md)
- [0020 — Goals that run: a plan, an approval, Open Media, and what was learned](0020-goals-that-run.md)
- [0021 — One memory for every agent, kept as files in the vault](0021-one-memory-for-every-agent.md)
- [0022 — Standing approvals: the person can say "don't ask again" for a few people](0022-standing-approvals.md)
- [0023 — One bridge, several agents, honest setup](0023-one-bridge-several-agents.md)
- [0024 — A voice that sounds like a person, and reads tone on the device](0024-a-voice-that-sounds-like-a-person.md)
- [0025 — AGPL-3.0 core, Apache-2.0 agent packages, CC BY 4.0 docs](0025-agpl-core-apache-agent-packages-cc-by-docs.md)
- [0026 — Outreach waits in Messages, goes from your own mailbox, and comes back in their words](0026-first-customers-wait-in-messages.md)
- [0027 — Nothing is out of an agent's reach: hand-offs and a connectors directory](0027-nothing-is-out-of-an-agents-reach.md)
- [0028 — Pitch Shorts are Open Media shorts about startups and investing, ranked for each person](0028-pitch-shorts-are-open-media-shorts-for-startups-and-investing.md)
- [0029 — Voice answers speech to speech](0029-voice-speaks-speech-to-speech.md)
- [0030 — The agent is the model](0030-the-agent-is-the-model.md)
- [0031 — Similar ideas reads the evidence](0031-similar-ideas-reads-the-evidence.md)
- [0032 — An idea is shared as a pitch deck, by link](0032-an-idea-is-shared-as-a-pitch-deck.md)

Notes for agents: add a record when a change moves ownership of data between systems, adds an external dependency, or removes a feature. Keep each under a page and link the code and docs it governs.
