# Sub-processors

Last updated: 2026-11-30. Customers will be notified at least 30 days
before any addition takes effect (DPA §6).

| Sub-processor | Purpose | Personal data processed | Region | Safeguards |
|---|---|---|---|---|
| Cloudflare, Inc. (US) | Website delivery, edge proxy, DNS, DDoS protection | Request metadata (IP address, user agent, URLs), all traffic in transit | Global edge | DPA + SCCs; ISO 27001; SOC 2 Type II |
| Render Services, Inc. (US) | Application hosting (API server) | All categories in memory while requests are processed; application logs | US (Oregon) | DPA + SCCs; SOC 2 Type II |
| Supabase, Inc. (US) | Managed Postgres database and file storage | All persisted data | US (us-west-1) | DPA + SCCs; SOC 2 Type II; encryption at rest |
| Open Media (operated by the Manifest founder) | Sign-in (passkey, email link, password) and founder messaging | Name, email, account identifiers, messages you send | US | Same operator and policies as Manifest |
| GitHub, Inc. (US) | Optional: repositories and issues you connect, and feedback reports | Repository data you choose to connect; feedback text | US | DPA + SCCs |

**AI providers.** Manifest does not run AI on its own account. AI features use the
OpenAI API key that you add in Account → AI settings, so OpenAI processes those requests
under your own agreement with OpenAI and its API data policies. Manifest stores your key
encrypted and sends OpenAI only the content needed for the feature you asked for.

Customer notification list: email hello@manifeststartup.com to be
informed of changes at least 30 days in advance.
