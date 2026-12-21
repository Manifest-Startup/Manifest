# Partner connections

Connected integrations are a founder's **key partners**: every Business Model Canvas lists them under Key Partners, and canvas generation treats them as current partners (facts), not candidates.

## How a partner gets connected

One path for the app and for agents: `startIntegrationConnection(serviceId, name)` (plugin tool `start_integration_connection`).

| Partner | What happens | Shown as |
| --- | --- | --- |
| Open Media | Linked when the person signs in with Open Media (the only sign-in) | Linked |
| One of the 6 providers below, **with its app registered** | Returns `connectUrl`; the person approves on the provider's official sign-in page; tokens are stored encrypted (`token_crypto`) | Linked |
| A social or chat network Open Media connects (Slack, LinkedIn, X, Meta…) | Returns Open Media's Connections link; connected there, never stored in Manifest | Not listed |
| Any other partner, or one of the 6 before its app is registered | Recorded straight away without credentials | Added as partner |

`integrations { linked }` tells the two apart. Credentials are never returned by the API or to agents.

## Status (2026-11-18)

None of the 6 provider apps is registered in production: `GET /auth/<provider>/start` answers `not_configured`, so Connect adds them as partners. Only Open Media is linked for real.

## Register a provider's official app (owner task)

For each provider, create an OAuth app in its developer console, set the redirect URI to
`https://manifeststartup.com/auth/<provider>/callback`, then add the two values as Render secrets on the backend service and redeploy. Connect then opens the provider's sign-in and the card shows **Linked**.

| Provider | Developer console | Render env vars | Scopes Manifest requests |
| --- | --- | --- | --- |
| `google` | Google Cloud Console → APIs & Services → Credentials | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | openid, email, profile, drive.readonly |
| `apple` | Apple Developer → Certificates, IDs & Profiles → Services IDs | `APPLE_CLIENT_ID`, `APPLE_CLIENT_SECRET` | name, email |
| `github` | GitHub → Settings → Developer settings → OAuth Apps (org: Manifest-Startup) | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | read:user, user:email, repo |
| `microsoft` | Microsoft Entra admin center → App registrations | `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET` | openid, email, profile, offline_access, User.Read |
| `notion` | notion.so/my-integrations → Public integration | `NOTION_CLIENT_ID`, `NOTION_CLIENT_SECRET` | (set in the integration's capabilities) |
| `stripe` | Stripe Dashboard → Connect → Settings (OAuth) | `STRIPE_CLIENT_ID`, `STRIPE_SECRET_KEY` | read_write |
| `apollo` | Apollo → Settings → Integrations → API Keys → **OAuth registration** (needs Apollo's approval) | `APOLLO_CLIENT_ID`, `APOLLO_CLIENT_SECRET` | read_user_profile, mixed_companies_search, mixed_people_api_search, people_match |

### Apollo.io: Sign in with Apollo instead of a saved key

Apollo replaces the pasted Apollo.io key for customer discovery. It is stored as its own
integration (`service_id = apollo_oauth`), so connecting never overwrites a key someone saved
earlier; prospect searches use the sign-in first, then a saved key, then `APOLLO_API_KEY`.
Until both env vars are set, nothing changes: the account page and `start_integration_connection`
keep offering the key.

Registration fields (Apollo shows the client secret once):

- **App Name:** Manifest
- **App Logo:** the Manifest app icon
- **OAuth Redirect URL:** `https://manifeststartup.com/auth/apollo/callback`
- **Scopes** (one per Apollo endpoint Manifest calls; from each endpoint's "Endpoint essentials"):
  - `read_user_profile` — `GET /users/api_profile` (Apollo adds it by default; also adds `app_scopes`)
  - `mixed_companies_search` — `POST /mixed_companies/search`, companies matching the profile (Apollo: paid plans only)
  - `mixed_people_api_search` — `POST /mixed_people/api_search`, a likely buyer at each company (no credits)
  - `people_match` — `POST /people/match`, a verified work email, only when asked (uses the person's credits)

Changing scopes later means everyone signs in again. Each person who connects needs Apollo's
"authorize third-party apps via OAuth" permission (or an Admin / Billing and Seat Manager
profile). Access tokens last 30 days and are refreshed a day early; every refresh rotates the
pair. Apollo documents no revoke endpoint: **Disconnect** deletes Manifest's copy.

Verify after each one: `curl -s https://manifeststartup.com/auth/<provider>/start` should no longer return `not_configured` (it needs a signed-in session to return the authorize URL).

Social and chat networks (Slack, LinkedIn, X, Meta and the rest of Open Media's connector
catalogue) have no Manifest provider: they are connected in Open Media, which is linked to the
Manifest account, so the integrations grid leaves them out and `startIntegrationConnection`
returns Open Media's Connections link (`OPEN_MEDIA_NETWORKS` in
`backend/app/services/integrations/connections.py`).

## Known gaps

- Tokens are stored but not refreshed: Google and Microsoft access tokens expire after about an hour. Add refresh before any feature calls those APIs with stored tokens.
- The other catalogue partners (Asana, Figma, HubSpot, Shopify, …) have no OAuth handler; they are added as partners by name. Adding one means a new `OAUTH_PROVIDERS` entry plus its app registration.
