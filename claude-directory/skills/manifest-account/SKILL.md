---
name: manifest-account
description: "Manage a person's Manifest account: profile, signed-in sessions (browsers, CLI, agents), privacy choices and data-subject requests (access, export, correct, object, erase), API keys, their own OpenAI key status and AI spend cap, connected integrations (GitHub: see manifest-github), surveys and contacting the team."
---

# Account, privacy and settings

## Profile
- `me`, `account`, `profile` read the person; `update_account` (input object) changes name, username, bio, location, skills, Gravatar or picture URL. Changing email may need re-verification.
- Gravatar: `update_account` with `gravatarHash` set to a gravatar.com link, their Gravatar email, profile name or hash (Manifest stores the hash; an unknown profile returns an error that says so). An uploaded picture shows instead while one is set, so to show the Gravatar send `profilePictureUrl: ""` in the same call. `gravatarHash: ""` removes it.
- Profile picture: `set_profile_picture_from_url` with a public https image link (PNG, JPEG, WebP or GIF, up to 3 MB). For a file on their device, `request_profile_picture_upload` returns a link where they pick it; give them the link and check `me` afterwards.

## Sessions and security
- `my_sessions` lists browsers, the CLI and AI agents signed in, including this one.
- `revoke_account_session` signs one out; `revoke_other_account_sessions` signs out everything but the current session (both need `confirm: true`; revoking this agent's own session disconnects you).
- `logout_user` signs this session out (needs `confirm: true`): from an agent that disconnects you, and the person reconnects Manifest in their AI app to use it again. Only when they ask you to disconnect.

## AI key and spend
- `ai_key_status` (never returns the key; `source: "agent"` means the app drafts with their own Claude Code or Codex through `manifest bridge`, with no key; to set that up they run `curl -fsSL https://manifeststartup.com/voice.sh | sh` once), `remove_openai_api_key` (needs `confirm: true`).
- Adding a key: `start_integration_connection` with serviceId `openai` (or `apollo`) returns `connectUrl`, a Manifest page where the person pastes it. The key never passes through chat or your context. Give them the link and its message, then check `ai_key_status`.
- `my_cost_dashboard` (spend this month by feature), `my_cost_preflight`, `set_variable_cost_cap` (monthly USD cap, or pause AI spend).

## Privacy and data rights
- `privacy_status`, `privacy_consent`, `privacy_set_consent`, `privacy_withdraw_consent` (needs `confirm: true`).
- Data-subject requests: `dsar_access` (what Manifest holds), `dsar_export` (portable JSON), `dsar_rectify`, `dsar_object`, `dsar_retention_exceptions`, `dsar_erase_certificate`.
- `dsar_erase` and `request_account_deletion` permanently delete the account. Explain that it cannot be undone, suggest `dsar_export` first, and only proceed with `confirm: true` after an explicit yes. Some of these need a fresh confirmation that it's really them (step-up): the tool then answers with `step_up_required` and an `action_required` link. Give them the link (or call `request_step_up` for one); when they've confirmed, call the same tool again within five minutes.

## API keys (for scripts)
- `keys_clients`, `keys_create_client`, `keys_delete_client`, `keys_revoke`, `keys_tiers`, `keys_usage`.
- New and replacement keys: `request_api_key` with `clientId` (new key) or `rotateKeyId` (replace a key; the old one works for 24 hours). It returns a link: give it to the person with its message. They confirm with a fresh sign-in and see the key once, on that page; it never comes back to you. Check `keys_clients` when they say it's done.

## Integrations and connectors
- `connectors` lists everything Manifest can connect to (Open Media, OpenAI key, GitHub, Gmail, Apollo.io key, Google, partners): whether it's connected, what it unlocks, which tools need it, and how to connect it. Check it whenever a task needs something the person hasn't connected, and offer to connect it instead of stopping.
- `integrations` and `integration` (never return credentials), `disconnect_integration` (needs `confirm: true`).
- Connected integrations are the person's **key partners**: every canvas lists them under Key Partners, Open Media included. An integration's linked field is true when the partner's own sign-in completed; otherwise it was added as a partner by name.
- `start_integration_connection` connects anything by `serviceId`: `github`, `gmail`, `google`, `open_media`, `openai`, `apollo`, `notion`, `stripe` or any service (give a `name` for a custom partner). Social and chat networks (Slack, LinkedIn, X, Meta, WhatsApp, Discord…) aren't Manifest integrations: they're connected in Open Media, which is linked to the Manifest account, so they return Open Media's Connections link (use the Open Media plugin if it's installed). Say what you'll connect first. The result status is connected, already connected, or needs browser: then give the person `connectUrl` (the provider's own sign-in page, or Manifest's page for a key), wait until they say it's done, and confirm with `connectors`. Never ask for passwords, keys or tokens in chat.
- `open_media_link` shows the linked Open Media account used for messages and pitch shorts.
- GitHub (connect it, repos, issues, pull requests, CI, releases): see the manifest-github skill. `github_bootstrap` still creates a repository for an idea.

## Feedback and trust
- `submit_survey`, `submit_contact_form` (show the message before sending).
- `trust_center`: Manifest's security posture. `voice_capabilities`: what Manifest's voice assistant can do.

`integration_health` says whether each connection works right now (Open Media is checked live). Use it when something that sends or reads through a connection fails, and say its `detail`.

**Admins only** (everyone else gets a permission error: say so plainly, don't retry; never paste other users' personal data beyond what the question needs): `admin_cost_overview` platform AI cost over a window, `survey_insights` company-wide survey results, `admin_agent_runs` agent runs across users, `admin_production_test_stats` production smoke-test pass rates, `admin_voice_test_runs` / `admin_voice_test_stats` / `admin_run_voice_test_case` voice-agent quality, and `admin_set_user_role` to change a user's role (needs `confirm: true`; name the user and the new role).
- Data requests from people: `admin_dsar_requests` and `admin_dsar_overdue` show the queue and its legal deadlines, `admin_open_dsar` records one that came in outside the app, `admin_update_dsar` moves it on (completed and rejected are final).
- Data breaches: `admin_open_breach_timer` starts the legal clock, `admin_breach_timers` shows what is due, `admin_breach_notified` records that the regulator was told (it sends nothing), `admin_close_breach_timer` ends it.
- Company single sign-on: `admin_sso_tenants` lists companies, `admin_save_sso_tenant` adds one or replaces all its settings (read the current ones first). A new user-sync token is a secret: the admin runs `manifest admin rotate-scim-token <slug>` in their own terminal.
