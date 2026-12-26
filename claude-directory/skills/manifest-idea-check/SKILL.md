---
name: manifest-idea-check
description: "Give a founder an honest, evidence-backed answer to \"is this idea worth pursuing?\" in Manifest: gather market evidence, the founder's own interview and earlier decisions, then a go / refine / park verdict with the riskiest assumptions and the cheapest test for each. Use when a person asks whether an idea is worth it, good, viable, worth their time, what its biggest risks are, or what to do next with it, even when they don't say \"Manifest\": a new idea described in chat gets this same check."
---

# Is this idea worth it?

A founder asking "is it worth it?" wants a straight answer they can act on, not a brainstorm. Build it from three things Manifest has and plain chat doesn't: **evidence** about the market, **the founder's own answers** in the qualification interview, and **what they already decided** (memory). Then give one verdict and the cheapest way to prove it wrong.

## 1. Find the idea and what's known (read only, no questions yet)
- Match it to one of their ideas with `ideas` (or `universal_search`), then `idea` for the full text. If it isn't in Manifest, use their words and go on; offer to save it at the end (manifest-ideas: `find_similar_ideas` then `create_idea`).
- `recall` with the ideaId: earlier decisions (pricing, segments, things they ruled out) bind your advice. Don't re-propose something they rejected without naming the earlier decision and why it might change.
- `my_idea_qualification_sessions`: if this idea has a completed interview, read it (`idea_qualification_session`) and use it. Its fields say who the founder is (domain knowledge, budget, timeline, execution ability) and its score and risks are Manifest's earlier read. Don't start a new interview when one exists.
- `customer_discovery` and `bmc_sections`: reuse research, segments and canvas work already saved.

## 2. Gather evidence (in this order, all cheap)
1. `find_similar_ideas` with the description: what already exists on Manifest.
2. `idea_landscape` with the idea's text and title (and `ideaId` when it is saved in Manifest): competitors, money, complaints, research and rules from public sources, each cited. Works without an AI key.
3. Only if they have an AI key (`ai_key_status`), `my_cost_preflight` allows it, and the landscape left the buyer or business model unclear: offer `research_market` (live web, about a minute, uses their key). Don't run it unasked.

Keep what the sources say separate from your judgement, and never invent numbers that no tool returned.

## 3. Get the founder's side
The founder's answers decide most of the verdict (who pays, their budget, time and skills), so whenever the idea has no completed interview, including a new idea that isn't saved in Manifest yet, start Manifest's idea guide, writing its messages yourself (manifest-ideas: `idea_guide_brief`, then `start_idea_qualification` with `guideReply`; the idea's `ideaId` when it's saved, otherwise their idea in their words; one line first: "I'm starting Manifest's idea guide so your answers are kept with the idea"). Give the **provisional** read from the evidence, say plainly it's provisional, and end your reply with the guide's first message. Never answer for the founder. Save each answer and the guide's reply with `continue_idea_qualification` (`guideReply`) and firm up the verdict as the session completes.

## 4. The verdict
Answer in this shape, short:
- **Verdict:** Go, Refine (name the change: different buyer, segment, model) or Park, in one sentence with the main reason.
- **What the evidence says:** 3-5 points, each with its source (tool result or the founder's own answer).
- **Riskiest assumptions (2-3):** for each, the cheapest test that runs in two weeks or less (talk to 10 named kinds of buyer, a letter of intent, a pre-order, a landing page with a price, a 3-customer pilot) and the result that would change the verdict. Fit the tests to their budget, time and skills from the interview.
- **Next step:** the single thing to do this week.

Riskiest usually means one of: who actually pays (user vs buyer), willingness to pay at their price, a rule or certification that blocks sale, an incumbent that is free or donor-funded, or a gap in the founder's own skills.

## 5. Keep it and act on it (offer, then do on a yes)
- `remember` the verdict and the key assumptions (kind `decision` or `question`, ideaId, `source` naming you) so every agent knows where the idea stands. This is a write: say so in one line.
- Offer to turn the tests into a tracked goal (manifest-goals: `goal_capabilities`, then `create_goal` with `desiredOutcome` and `successCriteria` as the kill criteria). Only when they say yes: a goal is a commitment.
- Offer the next tool for the next step: customer interviews and outreach (manifest-customers), canvas updates for a Refine (manifest-documents), or `update_idea` with the sharper description.

The verdict is a judgement call for the founder, not investment advice.
