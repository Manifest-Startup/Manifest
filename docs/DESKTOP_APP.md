# The Manifest app (install from the browser)

People install Manifest from **manifeststartup.com/download** (linked from the home page header, a band on the home page and the footer). On Mac, Windows, Linux, ChromeOS and Android it is the site's web app manifest (`frontend/public/manifest.json`) installed by Chrome, Edge, Arc or Brave; on a Mac with Safari it is File → Add to Dock. iPhone people get the Expo app's public TestFlight beta (`mobile/`, a separate codebase).

## Why it is always the same as the website

The installed app has no code of its own. Its window loads the deployed site, so every release reaches it on the next load, with the same account, ideas and features. Three things keep that true:

1. **Open windows switch to new releases.** `frontend/src/features/core/appUpdates.ts` checks which entry script the server serves when the window comes back into view and every 30 minutes. If a new build is out, the next in-app navigation loads it (nothing reloads mid-typing). If a page's code was removed by a deploy (`vite:preloadError`), it reloads once.
2. **Offline shell stays network-first.** In local-vault mode `public/vault-sw.js` caches the app shell for offline use, but pages always try the network first, so a deploy shows up as soon as there is a connection.
3. **A guard test.** `frontend/src/features/install/__tests__/installApp.test.ts` fails if the manifest stops being installable, its `id` changes (that would orphan installed apps), an icon file is missing, or a shortcut points at a route `App.tsx` no longer has.

The one-click "Install app" button uses Chrome's `beforeinstallprompt`, captured at boot (`features/install/installApp.ts`). Inside the installed app the home-page band hides and `/download` says it is up to date.
