# mobile/ — Expo app (child guide)

Expo SDK 58, React Native 0.88, Expo Router, TypeScript strict, React Compiler. Read `README.md` for the architecture.

## Commands

- `npm run check`: tsc, eslint and jest. Run it before declaring work done (also `python3 scripts/check.py --only mobile` from the repo root, which adds the schema contract check).
- `npx expo install <pkg>` for any dependency: it picks SDK-compatible versions. Pin exact versions for non-Expo packages.
- `npx expo-doctor` after dependency or config changes.
- Builds: `eas build -p ios --profile preview` (cloud simulator app). TestFlight: `bash scripts/ship-testflight.sh`, run by the owner only.

## Rules

- **No local simulators or emulators**, ever (machine rule). Test on EAS: cloud builds, `eas simulator:start`, EAS Workflows.
- **GraphQL lives in `src/core/api/operations.ts` only.** Select just the fields a screen renders. Keep `types.ts` in step with the schema's nullability, and run `scripts/check_mobile_graphql.py` after backend schema changes.
- **Layers:** `src/app` routes re-export screens; screens use feature hooks (`features/*/queries.ts`); hooks call operations. Screens never call `fetch`. Query keys come from `core/query/keys.ts`.
- Tokens only in SecureStore via `core/auth/token-store.ts`. Never log tokens or GraphQL variables. Mark any query with secrets `meta: { persist: false }`.
- AI generation uses the person's own OpenAI key. Handle `APIError` kind `needsAIKey` by pointing to Account.
- Reanimated shared values: use `.set()` / `.get()` (React Compiler lint). Gesture handler v3 hooks (`useTapGesture`), not the deprecated `Gesture.*` builders.
- Native look: `Stack.Toolbar` / `NativeTabs` from `expo-router` for headers and tabs; SF Symbols through `Icon`; colours and spacing from `design/tokens.ts`.
- Expo APIs change every SDK. Check `https://docs.expo.dev/versions/v58.0.0/` or `https://docs.expo.dev/llms.txt` before using one from memory.
- `ios/` and `android/` here are generated (CNG) and ignored. Configure native behaviour in `app.json` and config plugins.
