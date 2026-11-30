# Manifest for iPhone (Expo)

The Manifest mobile app, built with Expo and React Native and shipped to TestFlight through Expo Application Services (EAS). It turns a rough startup idea into an investable plan on your phone: pressure-test the idea, draft the Business Model Canvas, pitch deck, product spec and patent, build the team and cap table, and message founders. It talks to the same GraphQL API as the web app (`https://manifeststartup.com/graphql`).

The native SwiftUI app in [`../ios`](../ios) is a separate, Apple-only codebase. This app is the one built in the cloud with EAS.

## What's in it

| Screen | What it does |
|---|---|
| **Ideas** | Greeting, the pressure-test hero, invitations, your ideas with plan progress, ideas shared with you. |
| **Idea** | Gradient hero, plan completeness ring, the pitch, a 3×3 canvas preview, four AI documents, team and history. Publish, edit, share, delete. |
| **Canvas** | Nine sections. Draft all, redraft one, or edit any of them. |
| **Documents** | Pitch deck, product requirements, provisional patent, landscape. Generate, read, edit, rewrite, share. |
| **Pressure test** | A short AI interview that ends in a 0–100 score with sub-scores and risks, then turns into an idea. |
| **Team & equity** | Collaborators and roles, invites, cap table, investments. |
| **Shorts** | Full-screen vertical pitch videos. Double-tap to like, comment, reshare, follow, open the idea. |
| **Inbox** | Founder messages through Open Media, with optimistic sending and unread badges on the tab. |
| **Portfolio** | Total committed, cash vs sweat equity, positions ranked by size. |
| **Search** | Native search field in the tab bar, your ideas and published ones, an assistant summary, recent searches. |
| **Account** | Profile, your own OpenAI key, Open Media, signed-in devices, feedback, sign out, delete account. |

## Architecture

```
src/
├── app/            routes only (Expo Router). Each file re-exports a screen from features/.
├── core/
│   ├── api/        GraphQL client (refresh-on-401, error mapping), typed operations, schema types
│   ├── auth/       OAuth 2.1 + PKCE (RFC 8252), Keychain token store with coalesced refresh, session
│   └── query/      TanStack Query client, persisted cache, query keys
├── design/         tokens, type scale, components, Markdown, formatting, haptics, the rising-M mark
└── features/       ideas, inbox, shorts, portfolio, search, account, onboarding: hooks + screens
```

- **Layers.** Routes → feature screens → feature hooks (`queries.ts`) → `core/api/operations.ts` → `core/api/client.ts`. Screens never call `fetch` or build GraphQL. All server state lives in TanStack Query. The only other state is the session.
- **Instant launch.** The query cache is persisted to disk (stale-while-revalidate), so every tab paints from the last session before the network answers. Secrets (AI key status, device sessions) are kept in memory only.
- **Sign-in.** Manifest's own OAuth server as a native public client: dynamic client registration, PKCE S256, the `com.manifeststartup.app:/oauth/callback` redirect, and the system web sheet (`ASWebAuthenticationSession`). The app never sees a password. Tokens are stored only in the Keychain (this device only). Refresh tokens rotate, and concurrent refreshes are coalesced into one. Guests get a server-backed guest workspace.
- **Optimistic UI.** Likes, follows, replies, marking read and deletes update at once and roll back on error.
- **Native feel.** iOS 26 native tabs and toolbars (Liquid Glass), large titles, form sheets, SF Symbols, haptics, Dynamic Type, VoiceOver labels and Reduce Motion support. Light and dark themes.
- **Design.** Ink, paper and one blue, taken from the web theme. Each idea gets its own deterministic gradient with the rising M as a watermark. The icon is an Icon Composer (`.icon`) asset, so it renders as Liquid Glass on iOS 26.

## Develop

Requires Node 22 or later.

```bash
npm ci
npm run check        # tsc + eslint + jest
npx expo start       # Metro, for a development build on your phone
```

`EXPO_PUBLIC_MANIFEST_API_URL=http://<your-mac>:8000` points a development build at a local backend. Release builds always use production. The GraphQL contract is checked against the backend schema by `python3 scripts/check_mobile_graphql.py` (it also runs in `scripts/check.py`, area `mobile`).

Testing runs in the cloud, never on a local simulator:

- `eas build -p ios --profile preview` builds a simulator app on EAS. Drive it on an EAS cloud simulator (`eas simulator:start --build-id …`).
- `bash scripts/ship-testflight.sh` builds for the App Store on EAS and submits to TestFlight. The owner runs it.

## Status

- Version 1.0.0. iPhone only (`supportsTablet: false`). The Android config is present but untested.
- Expo project `@mihirkavishwar/manifest` (`e03c3c33-d389-4571-b8fc-ffe6ad4f5555`). Bundle ID `com.manifeststartup.app`.
- Not yet included: push notifications, live voice, idea qualification history, investments creation, import/export, and iPad layouts.
