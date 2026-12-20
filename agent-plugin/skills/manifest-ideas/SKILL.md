---
name: manifest-ideas
description: "Create, find, edit, publish, import, export and qualify startup ideas in Manifest. Use when a person wants to capture a new idea, improve one, check if it's novel, run the idea-qualification interview, or move ideas in or out of Manifest."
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

## Qualification interview
Manifest interviews the founder to sharpen an idea before documents are generated.
1. `start_idea_qualification` with the person's rough idea text; it returns the first questions.
2. Ask the person those questions in your own words; don't invent answers. Send their answers with `continue_idea_qualification` (sessionId + userMessage). Each answer becomes a citable passage in the idea's knowledge graph, so after every answer sync the local vault (manifest-vault) if the person keeps one.
3. Repeat until the session reports it is complete; summarise the verdict.
- `my_idea_qualification_sessions` lists past interviews; `idea_qualification_session` reads one.

## Move ideas in and out
- `export_ideas` exports every idea as `json`, `csv` or `markdown`.
- `import_ideas` imports note exports and backups (fileContent, fileFormat, filename). Show the person what will be imported first.
