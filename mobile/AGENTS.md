# mobile/ — the app shell (child guide)

Expo SDK 58, React Native 0.88, Expo Router, TypeScript strict. The app is the web app in a native web view (ADR 0030); read `README.md`.

## Commands

- `npm run check`: tsc, eslint and jest (also `python3 scripts/check.py --only mobile` from the repo root).
- `npx expo install <pkg>` for any dependency; `npx expo-doctor` after dependency or config changes.
- Builds: `eas build -p ios --profile preview` / `-p android`. TestFlight: `bash scripts/ship-testflight.sh`, run by the owner only.

## Rules

- **No local simulators or emulators**, ever (machine rule). Test on EAS: cloud builds, `eas simulator:start`, EAS Workflows.
- **Features belong in the web app (`frontend/`), not here.** The shell only adds what needs native code: sign-in in the system sheet, external links, microphone, back button, safe areas, offline. A new native piece needs a reason in ADR 0030's terms.
- Navigation rules live in `src/shell/routing.ts` (pure and tested); sign-in in `src/shell/signIn.ts` with the backend's `/api/auth/app/*`. Never put a session token or code in a log.
- Expo APIs change every SDK. Check `https://docs.expo.dev/versions/v58.0.0/` before using one from memory.
- `ios/` and `android/` here are generated (CNG) and ignored. Configure native behaviour in `app.json` and config plugins.
