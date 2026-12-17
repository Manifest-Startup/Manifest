# Manifest for iPhone and Android

The Manifest app is the web app in a native shell ([ADR 0030](../docs/adr/0030-one-ui-the-app-is-the-web-app-in-a-native-shell.md)): every screen and feature is the web app's own, so the app always matches `https://manifeststartup.com`. Built with Expo and shipped through Expo Application Services (EAS), the same way as Open Media's apps.

## What the shell adds

| Native piece | Why |
|---|---|
| Sign-in in the system sheet | Open Media's passkeys (on `openmedia.site`) work there, not in a web view. The browser session is handed to the web view through `/api/auth/app/*`. |
| Links to other sites open in the browser | Manifest's own pages stay in the app; everything else never loads inside its frame. |
| Microphone | Voice and dictation, for Manifest's own pages only. |
| Android back button, safe areas, offline screen | The basics of a native app. |
| `ManifestApp/<version>` in the user agent | The web app hides install prompts inside the app. |

## Layout

```
src/
├── app/      Expo Router: one screen (index) and the sign-in return route
└── shell/    WebShell (the web view), routing (which links stay, sign in, or leave; tested),
              signIn (system sheet + PKCE hand-off), pkce, config
```

## Run and test

- `npm ci`, then `npm run check` (tsc, eslint, jest).
- Builds and device tests run on EAS only: `eas build -p ios --profile preview` (cloud simulator app), `eas build -p android --profile preview` (APK). Never a local simulator or emulator.
- `EXPO_PUBLIC_MANIFEST_URL=http://<your-mac>:5173` points a development build at a local web app.
- TestFlight: `bash scripts/ship-testflight.sh`, run by the owner only.

## Limits

- Most of the app needs the network; offline, people get the web app's own offline behaviour and a retry screen.
- File downloads from the web view (exports) aren't wired to the share sheet yet.
