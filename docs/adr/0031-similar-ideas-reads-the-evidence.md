# 0031. Similar ideas reads the evidence instead of listing it

- Status: Accepted (2026-12-24). Builds on [0030](0030-the-agent-is-the-model.md).
- Code: `backend/app/services/ideas/landscape.py` (finds and numbers evidence), `backend/app/services/ideas/landscape_insight.py` (reasons over it), `backend/app/graphql/resolvers/ideas.py` (`ideaLandscape`), `frontend/src/features/ideas/components/LandscapeInsight.tsx` and `InsightVisuals.tsx`; tests `backend/tests/test_landscape_insight.py`, `frontend/src/features/ideas/__tests__/landscapeInsight.test.tsx`.

## Context

The panel had good cited sources but left the thinking to the founder: a list of results, or with a key, a thirteen-section market memo. Neither said quickly what exists, what it means for this idea, what nobody knows and what to do next.

## Decision

- **Evidence and reasoning are separate modules.** `landscape` returns numbered items; `landscape_insight` turns them into `insight`: a few sentences, up to four cards, visuals and the gap. The panel draws what it is given.
- **Every sentence has a basis:** `observed` (cited), `reading` (ours) or `open` (unknown). The panel shows no labels or headings: it reads as one conversation, so the wording itself says which is which. Summary and sources stay in the open, not behind a dropdown. Finding nothing is `open`, never proof that nothing exists.
- **The model is checked.** Unknown citations, quotes that aren't in the source and numbers no cited source states are dropped. Prices, ratings and trends in visuals come only from sources; a positioning map has three steps an axis because it is a judgement.
- **It works without a key**, assembled from the sources' own facts. With one, two calls run on the founder's key: one names the problem to search for in general words, one writes the read. This replaces the memo.
- **The gap is evidence, not advice.** Under the opening read, `gap` says which complaint low reviews share (up to 50 recent reviews of each of four nearby apps, sorted by keywords), how many reviewers say they paid, and which part of the idea store listings never mention. Under 10 low reviews, or no complaint in a quarter of them, it says there is no pattern and names what comes up most. The box is always there (2026-12-25): with no counts it gives one person's voice, or says none was found. An unmentioned feature is described as open space or a lack of demand. A model may add to the counts, never replace them. It replaced `nextStep`, which read as an order.
- **Market size is who spends the money.** `market_size.py` matches the note to one of 20 kinds of US household spending and to the households it names, then a donut shows the split with those households marked, and TAM, SAM and SOM in dollars. The dollars are the Bureau of Labor Statistics' own, shipped in `consumer_spending.json` and refreshed each autumn with `scripts/update_consumer_spending.py`. SOM is one in 1,000, labelled as arithmetic, not a forecast. **Every idea gets one (2026-12-25):** ideas about work are sized by what US employers pay the people who do that work (`job_wages.json`, refreshed with `scripts/update_job_wages.py`), and a note that names no market gets everything households buy, or all wages. When it doesn't say who it is for, the largest group stands in and is labelled "Largest group", not "Your customers". With AI, the model picks the closest published numbers by code; it can't supply a number.
- **No question box.** Questions belong to universal search; the panel contacts no one and gives no instructions.

- **One small picture per kind of evidence**, placed under its paragraph: ratings, public money, revenue, low reviews, threads, industry size and papers by year. Each plots one stated measure and says what it can't show; money that only shares a phrase with the note isn't drawn.
- **The panel is titled "Market research"** because it covers far more than similar ideas. API names stay.

- **It takes about a third of the window** (420 to 560px, drag to change, never over half), so lines hold 50 or more characters and the note stays first. The edge is a fading hairline, the gap sits under the opening read, and nothing in the panel animates while the founder writes.

- **Research is saved with its idea (2026-12-25).** `saved_research.py` keeps what was found and AI's read in `idea_market_research`, so opening an idea shows it at once on any device. It is redone when a word that matters in the note or title changes (filler words and punctuation don't count), when AI becomes able to read it, an hour after AI failed, or after 30 days. Empty searches are never kept, and neither is a `query` of the person's own.
- **An idea's made-up name doesn't steer the search**, the note's opening counts twice, and when nothing matches the whole note each phrase is searched alone.

## Consequences

- The migration `20261226023746_idea_market_research.sql` makes the table. Until it is applied, research works but is done again each time.

- `summary` stays for existing callers as the detail behind the read; its thirteen fixed leads are gone.
- Reddit refuses automated access (HTTP 403), so it isn't a source. Hacker News comments stand in for conversations and skew technical.
- Visuals for maps, segments, journeys and market size wait until a source gives data for them.
