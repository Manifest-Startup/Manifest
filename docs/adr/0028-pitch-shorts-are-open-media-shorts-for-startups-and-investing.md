# 0028. Pitch Shorts are Open Media shorts about startups and investing, ranked for each person

- Status: Accepted (2026-12-08).
- Builds on: ADR 0001 (Open Media carries communication), the Pitch Shorts contract in `docs/OPEN_MEDIA_CONTRACT.md` §3.
- Code: `backend/app/services/pitch_reels/recommend.py` (pool, topic filter, scoring, variety), `service.py` (`list_feed`, `_network_payload`, reactions by post id), `integrations/open_media/clips.py` (`search_videos`, `normalize_network_clip`); `PitchReel.source`, `sourceUrl`, `reason`, `canReact`; web `PitchReelsPage.tsx`, Expo `ShortsScreen.tsx`, iOS `ShortsView.swift`.

## Context

Pitch Shorts only showed Manifest founders' own generated pitch videos. Few ideas are published with a video, so the feed was empty in production. Open Media already reads short videos from its own posts and from the open networks (Lens, Farcaster, Bluesky, Mastodon, Nostr, Hive, DeSo), but its feed lenses don't filter clips well (the "work" lens returns nothing for clips) and a connected app can't combine a lens with its own clips.

## Decision

- **The Shorts tab is Open Media's shorts**, limited to startups, fundraising, investing and building a company, with founders' pitch clips mixed in and ranked first among equals.
- **Candidates** come from ten public Open Media searches ("videos about startups", "… venture capital", "… investing", …), run in parallel. The pool is cached (Redis when set) for 24 h, refreshed in the background after 20 min, served stale while it refreshes, and built when the server starts. If every search fails the old pool stays.
- **Topic filter**: a weighted, readable lexicon (title words count 1.5x). A short needs two topic words, or one strong word in its title. Charity appeals don't count as fundraising; unsafe words (adult, gambling) remove a short; spam words (airdrop, giveaway, memecoin) push it far down.
- **Score** = relevance (fit³) × freshness (60-day half-life, floor 0.35) × engagement (log of likes, reposts, replies, capped) × quality (poster, real caption) × personal fit (words from the person's own ideas) × source prior (Manifest founders 1.6, Open Media posts 1.15) × a small daily per-person jitter.
- **Variety**: no author twice within three shorts, no long runs from one network, topics alternate. Blocked authors (`om:<network>:<handle>`) are removed before ranking.
- **Every short says why** (`reason`: "Fundraising", or "Fundraising · close to your idea “X”").
- **Reactions** work only where Open Media allows them from an app: Manifest pitches and Open Media's own posts (`om:open-media:<post id>`). Other shorts show "View on <network>" and share their original link; follow only applies to Manifest founders.

## Consequences

- No new tables or migrations, no model calls, no watch tracking. Ranking is deterministic and tested.
- The first viewer after a cold start without a cached pool waits for the searches (about 10–15 s). Startup warming makes that rare.
- Open Media's search returns newest-first and reads each network live, so the pool reflects what those networks have, and Lens is most of it. Better recall (search with paging, a clips lens that works) belongs in Open Media.
- Some network video hosts are slow or dead. Players show the poster and a "can't play here" note, and the person swipes on.
