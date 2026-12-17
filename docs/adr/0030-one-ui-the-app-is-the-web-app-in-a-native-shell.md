# 0030. One UI: the app is the web app in a native shell

- Status: Accepted (2026-12-16). Retires the SwiftUI app (`ios/`) and the Expo app's own screens.

## Context

Manifest had three user interfaces: the web app (Vite + React, about 26,500 lines of UI), a SwiftUI app for iPhone, iPad and Mac (about 7,400 lines), and an Expo app for iPhone (about 6,400 lines). The two native apps covered a third of the web app or less (no Notes wall, voice agent, memory, vault, messages to customers, docs) and looked different from it and from each other. Every feature had to be built up to three times and still drifted. The SwiftUI app also crashed at sign-in on macOS (an actor-isolation trap in its auth sheet callback).

Open Media, Manifest's sister product, ships one codebase to web, iOS and Android (Expo, cloud builds on EAS). Its rule is one implementation per capability, reached by every surface (Open Media ADR 0048, Manifest ADR 0004/0027).

## Decision

- **The web app is the only UI.** Every screen, feature and fix ships once and reaches every device at once.
- **iPhone and Android: one Expo app (`mobile/`) that hosts the web app in a native web view** and adds only what needs native code:
  - Sign-in in the system sheet (`ASWebAuthenticationSession` / Custom Tabs), because Open Media's passkeys (RP ID `openmedia.site`) work there and not in an embedded web view.
  - Websites and email open outside the app; Manifest's own pages stay in it; `javascript:`, `data:` and other apps' schemes go nowhere.
  - The microphone for voice and dictation (Manifest's own pages only), the Android back button, safe areas, an offline screen.
  - Its user agent ends in `ManifestApp/<version>`, so the web app knows it runs inside the app (`isRunningAsApp`) and hides install prompts.
- **Mac, Windows, Linux and Chromebook: the installed web app** (`/download`), as before. There is no separate Mac app.
- **Built and tested like Open Media:** Expo on EAS cloud builds, never a local simulator.

### Sign-in hand-off

The system sheet and the web view keep separate cookies, so the sheet's browser session is handed to the web view with the same code service the CLI uses (ADR 0003), under its own audience:

1. The shell opens `GET /api/auth/app/authorize?state&code_challenge&code_challenge_method=S256` in the sheet.
2. Signed out, a guest, or not signed in within the step-up window: Open Media sign-in first, then back.
3. The person confirms "Sign in to the Manifest app?" (a link bound to the browser session, CSRF). The sheet goes to `manifest://signed-in?code&state`.
4. The web view posts `code` + `code_verifier` to `POST /api/auth/app/session`, which checks the PKCE verifier, single use, expiry (120 s), that the approving session is still active, and that the request is the app's own navigation (its `ManifestApp/` user agent, no cross-site `Sec-Fetch-Site`, no foreign `Origin`), so a form on another site can't sign a browser in to someone else's account. It sets the session cookie, merges a guest workspace started in the app, and continues.

The confirmation step stops a link to the authorize page, opened by another app that claims the `manifest:` scheme, from signing that app in silently. The session still comes from a real Open Media browser sign-in; no bearer token is ever turned into a browser session.

## Consequences

- The app always matches the web app, including features native never had.
- About 13,800 lines of native UI, two GraphQL contract checks and the Swift test target are gone. `scripts/check.py` area `ios` is removed; area `mobile` checks the shell.
- The app needs the network for most things; the web app's own offline behaviour (vault, cached pages) is what people get offline.
- App Store review: a thin web wrapper can be refused (guideline 4.2). The shell's native sign-in, microphone, deep links and share sheet are its native features; add push notifications and a share extension if review asks for more.
- Follow-ups: universal links (`applinks:manifeststartup.com`) so web links open the app; `webcredentials` on `openmedia.site` if Open Media wants passkeys inside the web view too; downloads from the web view (exports) through the share sheet.
