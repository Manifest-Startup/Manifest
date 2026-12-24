# 0031. Similar ideas reads the evidence instead of listing it

- Status: Accepted (2026-12-24). Builds on [0030](0030-the-agent-is-the-model.md).
- Code: `backend/app/services/ideas/landscape.py` (finds and numbers evidence), `backend/app/services/ideas/landscape_insight.py` (reasons over it), `backend/app/graphql/resolvers/ideas.py` (`ideaLandscape`), `frontend/src/features/ideas/components/LandscapeInsight.tsx` and `InsightVisuals.tsx`; tests `backend/tests/test_landscape_insight.py`, `frontend/src/features/ideas/__tests__/landscapeInsight.test.tsx`.

## Context

The panel had good cited sources but left the thinking to the founder: a list of results, or with a key, a thirteen-section market memo. Neither said quickly what exists, what it means for this idea, what nobody knows and what to do next.

## Decision

- **Evidence and reasoning are separate modules.** `landscape` returns numbered items; `landscape_insight` turns them into `insight`: a few sentences, up to four cards, visuals and one next step. The panel draws what it is given.
- **Every sentence has a basis:** `observed` (cited), `reading` (ours) or `open` (unknown). The panel shows no labels or headings: it reads as one conversation, so the wording itself says which is which. Summary and sources stay in the open, not behind a dropdown. Finding nothing is `open`, never proof that nothing exists.
- **The model is checked.** Unknown citations, quotes that aren't in the source and numbers no cited source states are dropped. Prices, ratings and trends in visuals come only from sources; a positioning map has three steps an axis because it is a judgement.
- **It works without a key**, assembled from the sources' own facts. With one, two calls run on the founder's key: one names the problem to search for in general words, one writes the read. This replaces the memo.
- **No question box.** Questions belong to universal search; the panel ends with one next step and contacts no one.

- **One small picture per kind of evidence**, placed under its paragraph: ratings, public money, revenue, low reviews, threads, industry size and papers by year. Each plots one stated measure and says what it can't show; money that only shares a phrase with the note isn't drawn.
- **The panel is titled "Market research"** because it covers far more than similar ideas. API names stay.

- **It takes about a third of the window** (420 to 560px, drag to change, never over half), so lines hold 50 or more characters and the note stays first. The edge is a fading hairline, the next step sits under the opening read, and nothing in the panel animates while the founder writes.

## Consequences

- `summary` stays for existing callers as the detail behind the read; its thirteen fixed leads are gone.
- Reddit refuses automated access (HTTP 403), so it isn't a source. Hacker News comments stand in for conversations and skew technical.
- Visuals for maps, segments, journeys and market size wait until a source gives data for them.
