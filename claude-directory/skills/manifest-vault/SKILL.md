---
name: manifest-vault
description: "Keep the founder's notes and ideas as linked Markdown notes in their Manifest vault, and save notes while they talk or write about an idea. Use when a person shares an idea, thinks out loud, asks to save or find a note, or asks how their ideas connect (knowledge graph)."
---

# Vault and knowledge graph

The vault is the person's Markdown notes and Manifest documents, kept in their Manifest account. Everything here goes through Manifest's tools; nothing is written to or run on the person's computer.

## Save notes as the person talks
Whenever the person describes an idea, thinks out loud, or dictates a note, save it right away; don't wait to be asked twice:

1. Keep their words. Light cleanup only (typos, filler); put your summary or open questions under a `## Summary` or `## Questions` heading after their text.
2. Call `put_vault_file` with `path` `Notes/<YYYY-MM-DD> <short title>.md`, no `baseSha256` (it's a new file), and `content`:
   ```markdown
   ---
   type: "note"
   created: "<ISO time with offset>"
   ideas:
     - "[[Manifest/Ideas/<idea title>|<idea title>]]"
   tags:
     - "note"
   ---
   # <short title>

   <their words>

   Related: [[Manifest/Ideas/<idea title>|<idea title>]]
   ```
   Link every idea the note is about (the idea's exact Manifest title) so the graph connects.
3. If it's a new idea, also create it in Manifest (`create_idea`, after `find_similar_ideas`; see manifest-ideas).
4. Tell them where it was saved in one line.

Saved notes are on the app's **Notes** page, as a list or a wall of cards.

## Finding and reading things
- `vault_files` returns the person's own files (notes and their writing), each with `path`, `content` and `sha256`; `vault_export` returns Manifest's generated idea, document and concept files. Quote the note with its path when answering "what did I say about…" questions.
- To change a note, pass the `sha256` you read as `baseSha256` to `put_vault_file`; if it changed since, nothing is written and you get the account's version back, so another device's edit is never overwritten.
- `idea_knowledge_graph` returns one idea's graph: each concept's `role` and `why`, `relations` with their sentences, and each related idea's `reason`. When the person asks how an idea connects, answer from these, quoting the `why` rather than guessing. Concepts come only from the founder's own words, never from generated documents.

## What's in the vault
- `Manifest/Ideas/<title>.md`: the idea, the founder's interview answers, documents, concepts, related ideas and a `## My notes` section that's theirs.
- `Manifest/Documents/<idea>/<document>.md`: canvas, pitch deck, PRD, patent draft, similar ideas, each line citing the sentence it draws on.
- `Manifest/Concepts/<concept>.md`: hubs linking every idea and passage that mention a concept.
- `Notes/<date> <title>.md`: their notes. `Memory/<idea>/<fact>.md` and `Conversations/<date time> Voice – <idea>.md`: what Manifest remembers and saved voice conversations (manifest-memory skill).

Notes are private: never paste them into public places (published ideas, comments, pitch shorts).
