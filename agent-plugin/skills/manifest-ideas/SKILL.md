---
name: manifest-ideas
description: "Create, find, edit, publish, import, export and qualify startup ideas in Manifest. Use when a person wants to capture a new idea, improve one, check if it's novel, talk an idea through with Manifest's idea guide (qualification), or move ideas in or out of Manifest."
---

# Ideas in Manifest

## Find and read
- `ideas` lists the person's ideas (newest first; `first`/`after` paginate). `idea` reads one in full.
- `universal_search` searches ideas, documents and people together; set `includeWeb` only when the person wants outside sources.
- `find_similar_ideas` checks novelty against existing ideas: use it before the person invests effort.
- `idea_landscape` researches the market around an idea with no AI key: competing apps with ratings and their low-star reviews (App Store), crowdfunding raises and public companies with their revenue (SEC EDGAR), federal grants and contracts (USAspending), launches and threads (Hacker News), open-source products (GitHub) and packages with real downloads (npm), papers (OpenAlex), clinical studies (ClinicalTrials.gov), FDA device clearances (openFDA), federal rules (Federal Register), Wikipedia with its readership trend and published Manifest ideas, plus when each competitor went online (Wayback Machine), and, when the server has their free keys, industry counts (US Census) and recent patents worldwide (European Patent Office). It returns cited results, the search terms it used and a `summary`: without an AI key, the evidence under competitive landscape, funding and market activity, customer pain points, market conversation, market sizing, demand signals, research evidence and regulatory and IP considerations; with one, an incubator-grade market assessment that adds an executive summary, substitutes and status quo, why now, white space, differentiation and defensibility, positioning for the pitch deck (a positioning statement and the competition slide's axes), key risks and open questions, and recommended next steps. Pass `query` to search the person's own words. Show each result with its source, and keep the brief's judgement separate from what the sources say.
- `idea_owner` says who founded an idea; `check_idea_access` says whether the person can see or edit it and with what role.

## Create and change
- `create_idea` needs a title; a description makes everything downstream better. When the person asks you to add an idea, run `find_similar_ideas` first, then create it right away (they already asked: don't ask again) and report both: what you saved and what similar ideas exist. Ask for a description only if they gave just a phrase.
- `update_idea` changes title, description or required skills.
- `delete_idea` is permanent (needs `confirm: true`). Suggest `export_ideas` first.
- `toggle_publish_idea` makes an idea public in discovery and pitch shorts, or hides it again (needs `confirm: true`; say who will see it).

## The idea guide (qualification)
Manifest's idea guide is a thinking partner, not a questionnaire: it researches the market live, looks for founder fit, adapts to how the founder talks, remembers what matters, and gives an honest score only when it has the evidence.
1. `start_idea_qualification` with `ideaId` when the idea is saved (its title and description are used), or with `initialIdeaText` in the person's words. Its `nextQuestion` is the guide's first message.
2. Pass the guide's message on faithfully (trim, don't rewrite its substance) and never answer for the person. Send their reply, in their words, with `continue_idea_qualification` (sessionId + userMessage); its `nextQuestion` is the guide's answer. Each answer becomes a citable passage in the idea's knowledge graph, so after every answer sync the local vault (manifest-vault) if the person keeps one.
3. Keep going while the person wants to. When `status` is `complete`, share the score and explanation from the session.
- An error means the guide couldn't answer (often a missing OpenAI key: send them to Account → AI settings) and nothing was saved: send the same reply again once it's fixed. Never make up a question to keep things going.
- A conversation started without `ideaId` can be tied to the idea later with `link_idea_qualification`.
- The guide writes what it learns to the person's Markdown memory (`Memory/`, source `manifest-guide`). If you also have another memory attached (mem0, Claude's memory), save the same lasting facts there too, so every agent knows them.
- `my_idea_qualification_sessions` lists past conversations; `idea_qualification_session` reads one.

## Move ideas in and out
- `export_ideas` exports every idea as `json`, `csv` or `markdown`.
- `import_ideas` imports note exports and backups (fileContent, fileFormat, filename). Show the person what will be imported first.
