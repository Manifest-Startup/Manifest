# ChatGPT plugin directory: submission kit

Copy-ready answers for listing the Manifest agent plugin (`agent-plugin/`) in the ChatGPT plugin directory. Field rules were checked against OpenAI's docs on 2026-12-17 (sources at the end). Never put passwords, tokens or reviewer credentials in this file, the repository or the ZIP.

## Build the package

```bash
python3 scripts/package_openai_plugin.py           # check the listing, then write the ZIP
python3 scripts/package_openai_plugin.py --check   # check only
```

It writes `build/openai/manifest-<version>-openai.zip` (git-ignored) with `plugin.json`, `mcp.json`, `skills/`, `assets/`, `LICENSE` and `NOTICE` at the root. Like the Claude directory copy it leaves out `scripts/` folders; the vault skill falls back to `put_vault_file`. The build is reproducible: the same files give the same bytes. Before writing, it checks field lengths, the category, URLs, colours, icons, the 5 + 3 test cases (and that every tool they name exists) and the OAuth block, and fails with a list of problems. `tests/tooling/test_openai_package.py` runs the same checks.

## Before you submit

1. **Deploy the backend and the edge Worker.** ChatGPT scans the live server. The backend must advertise `authorization_response_iss_parameter_supported` and return `iss` on every authorization redirect (RFC 9207); the Worker must serve the regenerated tool list (accurate `openWorldHint`) and `/.well-known/openai-apps-challenge`. Check after deploying:
   ```bash
   curl -s https://manifeststartup.com/.well-known/oauth-authorization-server | jq .authorization_response_iss_parameter_supported   # true
   ```
2. **Set the domain-check token.** Copy the token the dashboard shows, then `cd deploy/cloudflare && npx wrangler secret put OPENAI_APPS_CHALLENGE_TOKEN`. The Worker serves it as plain text at `https://manifeststartup.com/.well-known/openai-apps-challenge` (404 until it is set).
3. **Prepare the reviewer account.** Manifest signs people in through Open Media. Create a dedicated Open Media account that signs in with email and password and has **no** second step (no passkey, authenticator app, email code or magic link), sign it in to Manifest once, and give it sample data: two or three ideas, at least one with a generated Business Model Canvas, and a conversation or two. Its credentials go only into the dashboard's Review details.
4. **Record the demo video** (required for MCP review): connect Manifest in ChatGPT, sign in, and run the five positive test cases. Upload it somewhere a reviewer can open without signing in and paste the URL in the dashboard.

## Listing

Portal: <https://platform.openai.com/plugins> → **Upload new or existing plugin**, organization **Manifest Startup**. Submitting needs a verified organization and the org owner role or "Apps Management Write".

| Field | Value (read from `agent-plugin/plugin.json` → `extensions.com.openai`) |
| --- | --- |
| Name | Manifest |
| Subtitle (≤30) | Test startup ideas fast |
| Description | `interface.longDescription` |
| Developer | Manifest Startup (legal entity: Anyfound, Inc.) |
| Category | **Business & Operations**: ideas, business model canvases, pitch decks, PRDs and patent drafts are business planning. Productivity was the earlier placeholder. |
| Starter prompts | List my Manifest ideas, newest first. · Turn my idea for a solar-powered cold storage startup into a Manifest idea. · Who has messaged me in Manifest? |
| Icon | `assets/icon.png` (512 × 512 PNG, white M on a dark rounded tile), used in light and dark mode |
| Brand colours | `#171717` light, `#FAFAFA` dark |
| Website | <https://manifeststartup.com/> |
| Support | <https://manifeststartup.com/contact> |
| Privacy policy | <https://manifeststartup.com/legal/privacy> |
| Terms | <https://manifeststartup.com/legal/terms> |
| Commerce | No |
| Countries | No restriction (`[]`) |

Package name: **`manifest-startup`** (the same as the Claude directory copy). OpenAI matches uploads to an app by package name and refuses to change an existing app's MCP URL, and the first draft, `manifest`, pointed at `/mcp`. The listing's display name stays "Manifest". The old `manifest` draft was never submitted; delete it in the dashboard when convenient.

## MCP server and sign-in

| Item | Value |
| --- | --- |
| URL | `https://manifeststartup.com/chatgpt/mcp` (streamable HTTP): the ChatGPT edition of `/mcp`. The packager rewrites `mcp.json` to it. |
| Auth | OAuth 2.1 + PKCE (S256), client mode **CIMD** (`mcp.json`). DCR also works (`/api/oauth/register`). |
| Endpoints | authorize `https://manifeststartup.com/api/oauth/authorize`, token `https://manifeststartup.com/api/oauth/token`, resource `https://manifeststartup.com/chatgpt/mcp` (metadata at `/.well-known/oauth-protected-resource/chatgpt/mcp`), scope `manifest` |
| Redirect | `https://chatgpt.com/connector_platform_oauth_redirect`, accepted from ChatGPT's metadata document; nothing to allowlist |
| Tools | 204 after sign-in: every tool except `editions.chatgpt.exclude` in `mcp-tools.generated.json` (the 7 `admin_*` tools, `github_api`, `github_api_request` and `connect_github`), set in `scripts/generate_agent_tools.py`. Every tool has a title and explicit `readOnlyHint`, `destructiveHint` and `openWorldHint`; destructive tools run only when called again with `confirm: true`. |

## Test cases

Five positive and three negative cases live in `review.test_cases`. Run the positive ones with the reviewer account before submitting.

## Review risks

- **Left out of the ChatGPT edition.** The generic GitHub passthroughs (`github_api`, `github_api_request`), `connect_github` (takes a token in chat) and the admin tools aren't served at `/chatgpt/mcp`, and the ZIP's skills don't mention them. They stay in every other host.
- **Writes outside Manifest.** GitHub writes that can overwrite a branch, start a deploy or close an issue, and public pitch-reel comments, need `confirm: true`; every GitHub tool has `openWorldHint: true`.
- **Document generation** uses the AI provider the person set up in Manifest; without one the tool returns a link to set it up. The test cases avoid generation.
- **Name.** The Claude directory reserves "Manifest" for another publisher. If ChatGPT does too, change `displayName` to "Manifest Startup".

## Sources

<https://developers.openai.com/plugins/deploy/submission>, <https://developers.openai.com/plugins/plugin-guidelines>, <https://developers.openai.com/plugins/build/auth>, <https://developers.openai.com/plugins/build/plugins>
