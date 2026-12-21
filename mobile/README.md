# Manifest for iPhone (Expo)

The Manifest mobile app, built with Expo and React Native and shipped to TestFlight through Expo Application Services (EAS). It is deliberately small, like Apple Notes: write or say your ideas, watch founders' pitch shorts, and message them. Everything else (canvas, documents, team, investing) lives in the web app. It talks to the same GraphQL API as the web app (`https://manifeststartup.com/graphql`).

The native SwiftUI app in [`../ios`](../ios) is a separate, Apple-only codebase. This app is the one built in the cloud with EAS.

## What's in it

| Screen | What it does |
|---|---|
| **Ideas** | Every idea as a note, newest first, grouped like Apple Notes (Today, Previous 7 Days, months). Long-press to delete. Ideas shared with you are listed last. |
| **Idea** | A title and the text under it. Saved a moment after you stop typing and on leaving, to the same idea the web app and your vault folder (`Manifest/Ideas/<Title>.md`) show. Someone else's idea opens read-only, with Upvote, Message founder, Report and Block. |
| **Idea guide** | The speech-bubble button on your idea opens an open conversation with Manifest's AI: who it's for, what already exists, why you. No fixed questions; it resumes where you left off and ends with a score, ratings, risks and founder fit (needs your OpenAI key). |
| **Voice dock** | The black capsule from the web, bottom right. The mic dictates into the note (on-device speech recognition). The blue orb talks to Manifest through the same live voice agent as the web (`/api/voice-agent/live`, needs your OpenAI key). |
| **Shorts** | Full-screen vertical pitch videos. Double-tap to like, comment, reshare, follow, open the idea. |
| **Inbox** | Founder messages through Open Media, with optimistic sending and unread badges on the tab. |
| **Account** | Profile, your own OpenAI key, Memory (what you and your agents remember; edit or forget), Spend and limits (this month's AI spend, a monthly cap and a pause switch), Open Media, signed-in devices, feedback, sign out, delete account. |

## Architecture

```
src/
├── app/            routes only (Expo Router). Each file re-exports a screen from features/.
├── core/
│   ├── api/        GraphQL client (refresh-on-401, error mapping), typed operations, schema types
│   ├── auth/       OAuth 2.1 + PKCE (RFC 8252), Keychain token store with coalesced refresh, session
│   └── query/      TanStack Query client, persisted cache, query keys
├── design/         tokens, type scale, components, Markdown, formatting, haptics, the rising-M mark
└── features/       notes (ideas), voice, shorts, inbox, account, moderation, onboarding: hooks + screens
```

- **Layers.** Routes → feature screens → feature hooks (`queries.ts`) → `core/api/operations.ts` → `core/api/client.ts`. Screens never call `fetch` or build GraphQL. All server state lives in TanStack Query. The only other state is the session.
- **Instant launch.** The query cache is persisted to disk (stale-while-revalidate), so every tab paints from the last session before the network answers. Secrets (AI key status, device sessions) are kept in memory only.
- **Sign-in.** Manifest's own OAuth server as a native public client: dynamic client registration, PKCE S256, the `com.manifeststartup.app:/oauth/callback` redirect, and the system web sheet (`ASWebAuthenticationSession`). The app never sees a password. Tokens are stored only in the Keychain (this device only). Refresh tokens rotate, and concurrent refreshes are coalesced into one. Guests get a server-backed guest workspace.
- **Notes and the vault.** The server keeps an idea's text as HTML (the web editor). The phone edits it as Markdown and converts both ways in `features/notes/markdown.ts`, which has unit tests; that is the same Markdown the vault folder holds.
- **Voice.** `features/voice/protocol.ts` speaks Pipecat's protobuf frames (RTVI messages and 16-bit PCM). Its test pins it byte-for-byte to the CLI's codec. `liveSession.ts` streams the microphone at 16 kHz with Apple's echo cancellation (`react-native-audio-api`) and plays replies at 24 kHz.
- **Optimistic UI.** Likes, follows, replies, marking read and deletes update at once and roll back on error.
- **Native feel.** iOS 26 native tabs and toolbars (Liquid Glass), large titles, form sheets, SF Symbols, haptics, Dynamic Type, VoiceOver labels and Reduce Motion support. Light and dark themes.
- **Design.** White paper, Apple greys and one blue, the same tokens as the web theme. The icon is an Icon Composer (`.icon`) asset, so it renders as Liquid Glass on iOS 26.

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
- Not on the phone by design: canvas, documents, pressure test, team, portfolio and search (use the web app).
- Not yet included: push notifications, rich text formatting toolbar, and iPad layouts. Live voice needs the person's own OpenAI key.
