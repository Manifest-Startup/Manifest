/**
 * Whether this browser knows about `manifest bridge` (Claude Code or Codex on this computer).
 * Tiny and dependency-free so the app's boot can import it without loading voice.
 */

/** Set once the bridge has answered in this browser, or its installer opened Manifest. */
export const BRIDGE_KNOWN_KEY = 'manifest.bridge.known';

/** The installer (voice.sh) opens Manifest with this, so the app starts using the bridge at once. */
export const BRIDGE_READY_PARAM = 'bridge';

/**
 * Whether this browser has reached the bridge before. Pages that ask in the background
 * (⌘K, Generate without a key) check this first, so people who never set the bridge up get no
 * loopback requests, console errors or Chrome's local-network prompt.
 */
export function bridgeKnown(): boolean {
  try {
    return window.localStorage.getItem(BRIDGE_KNOWN_KEY) === '1';
  } catch {
    return false;
  }
}

export function rememberBridge(): void {
  try {
    window.localStorage.setItem(BRIDGE_KNOWN_KEY, '1');
  } catch {
    // Storage blocked: the next background ask just won't try the bridge.
  }
}

/** At boot: `?bridge=ready` from the installer marks the bridge known and leaves the URL clean. */
export function noteBridgeFromInstaller(): void {
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.get(BRIDGE_READY_PARAM) !== 'ready') return;
    rememberBridge();
    url.searchParams.delete(BRIDGE_READY_PARAM);
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  } catch {
    // No URL or history API: the bridge is found the first time voice opens instead.
  }
}
