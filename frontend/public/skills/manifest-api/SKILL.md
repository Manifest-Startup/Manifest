---
title: Manifest API integration
description: Use Manifest's public REST API to manage a user's startup ideas and generate startup documents.
---
# Manifest API integration

Use this skill when a user asks to create, list, update, delete, or generate documents for their Manifest startup ideas.

## Authentication

The user must create an API key in their signed-in Manifest account and provide it to the agent through the agent's secure credential interface. Never ask the user to paste a key into an ordinary chat. Send the key only as `Authorization: Bearer <key>` to `https://manifeststartup.com/api/v1`. Keys are scoped; reads need `ideas.read`, writes and generation need `ideas.write` (or the coarse `read` and `write` scopes).

## Available operations

- `GET /api/v1/` returns public API information without a key.
- `GET /api/v1/ideas` lists ideas belonging to the key owner.
- `POST /api/v1/ideas` creates an idea from a title and optional description.
- `GET /api/v1/ideas/{idea_id}` reads one of the owner's ideas.
- `PATCH /api/v1/ideas/{idea_id}` updates its title or description.
- `DELETE /api/v1/ideas/{idea_id}` deletes that idea; get explicit user approval before deleting.
- `POST /api/v1/ideas/{idea_id}/generate` creates requested documents: `business_model_canvas`, `pitch_deck`, `prd`, or `patent`. Generation runs synchronously and may take time.
- `GET /api/v1/ideas/{idea_id}/versions` lists saved versions; `POST .../versions/{version_id}/restore` puts one back (the current text is kept as a version).
- `GET /api/v1/ideas/{idea_id}/deck` reads the idea as a pitch deck; `deck.pdf` and `deck.pptx` download it.
- `PUT /api/v1/ideas/{idea_id}/deck/share` turns on a public link anyone can open, or updates its slides; get explicit user approval first. `DELETE` turns it off for good.
- `GET /api/v1/ideas/{idea_id}/collaborators` lists people; `POST` (`email`, `role`) invites, `PATCH` and `DELETE` on `/{user_id}` change or remove someone. Get approval before inviting or removing.
- `GET /api/v1/ideas/{idea_id}/market-research` returns competitors, prices, market size and gaps with sources.
- `GET /api/v1/usage` reads usage information.

## MCP

The same operations are available over Streamable HTTP at `https://manifeststartup.com/mcp`.
Configure the MCP client with the user's API key as an `Authorization: Bearer ...` header.
The server exposes `list_ideas`, `create_idea`, `get_idea`, `update_idea`,
`delete_idea`, `generate_documents`, and `get_usage`. Ask for explicit approval before
calling `delete_idea`.

## References

Read [the API reference](https://manifeststartup.com/docs/api) and [OpenAPI](https://manifeststartup.com/openapi.json). Errors use JSON; on HTTP 429, back off. Generated content is a draft for the founder to review, not legal, financial, or investment advice.
