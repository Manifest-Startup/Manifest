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
Manifest's idea guide is a thinking partner, not a questionnaire: positive and visionary but grounded in market research, looking for founder fit, adapting to how the founder talks, remembering what matters, and giving an honest score only with evidence. **You are its model**: write the guide's messages yourself, with no OpenAI key, and Manifest keeps the conversation, fields, score and memories under the same rules.
1. **Start.** `idea_guide_brief` with `ideaId` (or `initialIdeaText` for an unsaved idea). Follow its `instructions` as the guide, use its `context`, research the market with your own web search when facts would change the advice, and write the opening in `replyFormat`. Save it with `start_idea_qualification` (same `ideaId`, plus `guideReply`). Show the person the message you wrote.
2. **Each reply.** Send nothing on the person's behalf: wait for their answer, then `idea_guide_brief` with `sessionId` and their words as `userMessage`, write the guide's answer, and save both with `continue_idea_qualification` (`sessionId`, the same `userMessage`, `guideReply`). List what you looked up in `guideReply.research` and up to three lasting facts in `guideReply.memories`.
3. **Finish** only when the brief's rules say you can: `decision: "complete"` with a score and explanation. Manifest refuses a score while too few fields are known; keep the conversation going instead.
- Never ask the person for an OpenAI key for this. Without `guideReply`, the same tools use Manifest's own AI on their key (that's for the app).
- Each answer becomes a citable passage in the idea's knowledge graph; after every answer sync the local vault (manifest-vault) if the person keeps one.
- A conversation started without `ideaId` can be tied to the idea later with `link_idea_qualification`.
- Facts go to the person's Markdown memory (`Memory/`, source `manifest-guide`). If you also have another memory attached (mem0, Claude's memory), save the same lasting facts there too.
- `my_idea_qualification_sessions` lists past conversations; `idea_qualification_session` reads one.

## Move ideas in and out
- `export_ideas` exports every idea as `json`, `csv` or `markdown`.
- `import_ideas` imports note exports and backups (fileContent, fileFormat, filename). Show the person what will be imported first.
