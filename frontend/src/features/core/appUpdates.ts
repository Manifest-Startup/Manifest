/**
 * Keep an open window on the newest Manifest.
 *
 * The website and the installed app (Chrome, Edge, Safari "Add to Dock") load the same
 * deployed files, so a new release reaches both on the next load. A window left open
 * across a deploy still runs the old build, and its not-yet-loaded pages point at files
 * the new deploy no longer serves. So:
 *
 * - when the window comes back into view (and every 30 minutes) we compare the running
 *   entry script with the one the server now serves; if it changed, the next in-app
 *   navigation loads the new build instead (nothing reloads under the person's cursor);
 * - if a page's code fails to load because it was replaced, we reload once at once.
 *
 * In development (no fingerprinted /assets entry) this does nothing.
 */

const CHECK_EVERY_MS = 30 * 60 * 1000;
const RELOAD_GUARD_KEY = "manifest.update.reloadedAt";
const RELOAD_GUARD_MS = 10_000;

let newBuildWaiting = false;
let started = false;

/** The fingerprinted entry script a page loads, e.g. `/assets/index-AbC123.js`. */
export function entryFromHtml(html: string): string | null {
  const tags = html.match(/<script\b[^>]*>/gi) ?? [];
  for (const tag of tags) {
    if (!/type=["']module["']/i.test(tag)) continue;
    const src = tag.match(/src=["'](\/assets\/[^"']+\.js)["']/i);
    if (src) return src[1];
  }
  return null;
}

export function runningEntry(doc: Document = document): string | null {
  const script = doc.querySelector<HTMLScriptElement>('script[type="module"][src^="/assets/"]');
  return script?.getAttribute("src") ?? null;
}

export const isNewBuildWaiting = () => newBuildWaiting;

/** Ask the server which build it serves now; remember if it is not the running one. */
export async function checkForNewBuild(fetchImpl: typeof fetch = fetch): Promise<boolean> {
  const running = runningEntry();
  if (!running || newBuildWaiting) return newBuildWaiting;
  try {
    const response = await fetchImpl("/", { cache: "no-store", headers: { Accept: "text/html" } });
    if (!response.ok) return false;
    const latest = entryFromHtml(await response.text());
    if (latest && latest !== running) newBuildWaiting = true;
  } catch {
    // Offline or the server is busy: try again next time.
  }
  return newBuildWaiting;
}

/**
 * Replace the browser's saved copy of a file that failed to load. A "not found" saved
 * during a deploy would otherwise come back on every reload.
 */
export async function refreshFailedFile(error: unknown, fetchImpl: typeof fetch = fetch): Promise<void> {
  const path = String((error as Error | undefined)?.message ?? "").match(/\/assets\/[\w.-]+/)?.[0];
  if (!path) return;
  try {
    await fetchImpl(path, { cache: "reload", signal: AbortSignal.timeout(5_000) });
  } catch {
    // Offline or slow: the reload still runs.
  }
}

/** Reload, but never in a loop (a broken deploy must not spin the window). */
export function reloadOnce(before?: () => Promise<void>): boolean {
  try {
    const last = Number(window.sessionStorage.getItem(RELOAD_GUARD_KEY) || 0);
    if (Date.now() - last < RELOAD_GUARD_MS) return false;
    window.sessionStorage.setItem(RELOAD_GUARD_KEY, String(Date.now()));
  } catch {
    // No storage: still reload; the guard is a nicety.
  }
  if (before) void before().finally(() => window.location.reload());
  else window.location.reload();
  return true;
}

/** Called on every in-app navigation: switch to the new build while changing pages. */
export function applyNewBuildOnNavigation(): boolean {
  return newBuildWaiting ? reloadOnce() : false;
}

export function startUpdateWatch(): void {
  if (started || typeof window === "undefined" || !runningEntry()) return;
  started = true;
  // Vite fires this when a lazily loaded page's file is gone (replaced by a deploy).
  window.addEventListener("vite:preloadError", (event) => {
    const { payload } = event as Event & { payload?: unknown };
    if (reloadOnce(() => refreshFailedFile(payload))) event.preventDefault();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void checkForNewBuild();
  });
  window.setInterval(() => void checkForNewBuild(), CHECK_EVERY_MS);
}

/** Test helper. */
export function resetUpdateStateForTests(): void {
  newBuildWaiting = false;
  started = false;
}
