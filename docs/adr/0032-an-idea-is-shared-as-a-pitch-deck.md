# 0032 — An idea is shared as a pitch deck, by link

Status: accepted (2026-12-24)

## Context

*Share* only invited people into the working note. That suits a co-founder, but it isn't how people show an idea to an investor, a customer or a friend: they send a deck that opens without an account. A raw note is also more than most people want to show, and an unpublished idea is private intellectual property.

## Decision

- **The deck comes first.** The Share dialog opens on the idea's slides, with *Present*, *PDF*, *PowerPoint* and *Copy link*. Inviting people to work on the idea sits below. Until a pitch deck is written, the slides are made from the note's own title and headings, without a model (`deck_from_note`).
- **A link is off until the owner asks for it.** `share_idea_deck` creates a 256-bit random address at `/deck/<token>`. Only the owner can turn it on or off, or see it.
- **The link shows a copy.** `idea_deck_shares` holds the slides as they were when shared. Later edits stay private until the owner picks *Update slides*, which keeps the address. The note, canvas, PRD, patent draft and the owner's name are never served.
- **Turning it off is final.** The row is deleted, and sharing again makes a new address.
- **One public field.** `shared_deck(token)` needs no account and returns only the title and slides. The page is marked `noindex` at the edge, renders Markdown without HTML or images, and is drawn outside the app's navigation in every layout.
- **Agents get the same three operations** (ADR 0004). `share_idea_deck` and `stop_sharing_idea_deck` need `confirm: true`.

## Consequences

- Anyone who has the link can read and copy the slides; there is no viewer list or password yet.
- The migration `20261224120000_idea_deck_shares.sql` has to be applied before the backend that reads the table.
- Slides are sized as a share of their own width, so the preview, full screen and PDF match. The PowerPoint export keeps its own layout.

Code: `backend/app/services/ideas/deck_share.py`, `frontend/src/features/decks/`, `frontend/src/features/collaboration/components/ShareDeck.tsx`. API: [`API.md`](../API.md).
