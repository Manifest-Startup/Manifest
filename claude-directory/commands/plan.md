---
description: Generate or write the drafts for an idea - Business Model Canvas, pitch deck and PRD (no OpenAI key needed)
argument-hint: "[idea title]"
---

Build the plan for my Manifest idea $ARGUMENTS (if none is named, list my `ideas` and ask which).

1. Check `ai_key_status`. With a key (and `my_cost_preflight` allowing it), `enqueue_background_tasks` for the Business Model Canvas, pitch deck and PRD, then poll `generation_job` until it's done, telling me it's running.
2. Without a key (or if I ask you to write them), write them yourself (manifest-documents → "Write it yourself"): read the idea, ask at most two sharp questions if it's vague, then for `similar_ideas`, `business_model_canvas`, `pitch_deck` and `product_requirements_document` get the `document_guide`, research what you can verify, write it, snapshot with `create_idea_version` if a version exists, and save with `save_idea_document`. No OpenAI key needed.
3. Summarise each document in a few bullets and say what's weakest. Don't publish anything. Then sync my vault if I keep one.
