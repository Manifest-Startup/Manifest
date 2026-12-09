import type { ApolloClient, NormalizedCacheObject } from '@apollo/client';

import { userVar } from './localState';

/**
 * The Apollo cache as it was when you last used Manifest in this browser, so the next visit
 * draws your ideas, the open note and your account at once (like Apple Notes) while the server
 * confirms in the background. It is never a source of truth: every query still refreshes from the
 * server, a different account never sees it, and signing out erases it.
 *
 * Stored in localStorage under one versioned key, capped in size, and kept for at most 14 days.
 */
const STORAGE_KEY = 'manifest.cache.v1';
/** Larger snapshots are not saved: parsing them would cost more than the round trip they save. */
export const MAX_SNAPSHOT_CHARS = 2_500_000;
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
const SAVE_INTERVAL_MS = 5_000;

interface Snapshot {
  userId: string;
  isGuest: boolean;
  savedAt: number;
  data: NormalizedCacheObject;
}

function storage(): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

function readSnapshot(): Snapshot | undefined {
  const raw = storage()?.getItem(STORAGE_KEY);
  if (!raw) return undefined;
  try {
    const snapshot = JSON.parse(raw) as Snapshot;
    if (!snapshot?.userId || !snapshot.data || Date.now() - snapshot.savedAt > MAX_AGE_MS) return undefined;
    return snapshot;
  } catch {
    return undefined;
  }
}

/** The account the saved cache belongs to; set once the server has confirmed who is signed in. */
let owner: { userId: string; isGuest: boolean } | undefined;

/**
 * Puts the saved cache back before the first render and, when it belongs to a signed-in person,
 * opens the workspace at once. GET_PROFILE (useAuthSync) still checks the session: if it was
 * signed out meanwhile, the person is sent to sign in and the copy is erased.
 */
export function restorePersistedCache(client: ApolloClient): void {
  const snapshot = readSnapshot();
  if (!snapshot) return;
  try {
    client.cache.restore(snapshot.data);
  } catch {
    clearPersistedCache();
    return;
  }
  owner = { userId: snapshot.userId, isGuest: snapshot.isGuest };
  refreshRestoredQueriesOnce(client);
  userVar({ isLoggedIn: true, authChecked: true, isGuest: snapshot.isGuest, userData: { userId: snapshot.userId } });
}

/**
 * Saved data is shown at once but is never trusted as current: the first time each query (name
 * plus variables) runs after a restore, a `cache-first` query becomes `cache-and-network`, so the
 * server's answer replaces the saved one moments later (a note edited on another device shows its
 * newer text). Later runs of the same query keep their own policy, so there is no extra traffic.
 */
function refreshRestoredQueriesOnce(client: ApolloClient): void {
  const refreshed = new Set<string>();
  const watchQuery = client.watchQuery.bind(client);
  client.watchQuery = ((options: Parameters<ApolloClient['watchQuery']>[0]) => {
    const policy = options.fetchPolicy ?? client.defaultOptions.watchQuery?.fetchPolicy ?? 'cache-first';
    if (policy !== 'cache-first') return watchQuery(options);
    const name = options.query.definitions.find((definition) => definition.kind === 'OperationDefinition')?.name?.value ?? '';
    const key = `${name}:${JSON.stringify(options.variables ?? {})}`;
    if (refreshed.has(key)) return watchQuery(options);
    refreshed.add(key);
    return watchQuery({ ...options, fetchPolicy: 'cache-and-network', nextFetchPolicy: options.nextFetchPolicy ?? 'cache-first' } as typeof options);
  }) as ApolloClient['watchQuery'];
}

/**
 * Called with the account the server says is signed in. A different account (or none) starts
 * from an empty cache, never from someone else's copy.
 */
export function confirmCacheOwner(client: ApolloClient, userId: string | undefined, isGuest = false): void {
  if (!userId) {
    owner = undefined;
    clearPersistedCache();
    return;
  }
  if (owner && owner.userId !== userId) {
    clearPersistedCache();
    // Drop what the other account's copy put in memory; active queries refetch for this one.
    void client.resetStore().catch(() => undefined);
  }
  owner = { userId, isGuest };
}

export function clearPersistedCache(): void {
  owner = undefined;
  try {
    storage()?.removeItem(STORAGE_KEY);
  } catch {
    /* nothing more to do */
  }
}

/** Saves the cache every few seconds while it changes, and when the page is hidden or closed. */
export function startPersistingCache(client: ApolloClient, enabled: () => boolean): void {
  if (typeof window === 'undefined' || !storage()) return;
  let last = '';
  const save = () => {
    if (!owner || !enabled()) return;
    let text: string;
    try {
      const data = client.cache.extract() as NormalizedCacheObject;
      text = JSON.stringify({ userId: owner.userId, isGuest: owner.isGuest, savedAt: Date.now(), data } satisfies Snapshot);
    } catch {
      return;
    }
    // Compare without the timestamp, so an unchanged cache is not written again.
    const content = text.replace(/"savedAt":\d+,/, '');
    if (content === last) return;
    last = content;
    if (text.length > MAX_SNAPSHOT_CHARS) {
      clearPersistedCache();
      return;
    }
    try {
      storage()?.setItem(STORAGE_KEY, text);
    } catch {
      /* storage full or blocked: the next visit just loads from the server */
    }
  };
  const idle = (task: () => void) => {
    const scheduler = (window as Window & { requestIdleCallback?: (cb: () => void, options?: { timeout: number }) => number }).requestIdleCallback;
    if (scheduler) scheduler(task, { timeout: 2_000 });
    else setTimeout(task, 0);
  };
  window.setInterval(() => {
    if (document.visibilityState === 'visible') idle(save);
  }, SAVE_INTERVAL_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') save();
  });
  window.addEventListener('pagehide', save);
}
