/**
 * Live updates (docs/REALTIME.md): one shared `liveUpdates` subscription per app, fanned out
 * to every component that listens. Events are hints ("goals changed"); listeners refetch.
 *
 * Polling stays as the fallback: `livePollInterval(live, ms)` keeps a surface's normal poll
 * while the socket is down, refused or unsupported, and stretches it to a slow safety poll
 * while live updates flow. Nothing regresses when WebSockets fail.
 */
import { useContext, useEffect, useRef, useSyncExternalStore } from "react";
import type { ApolloClient } from "@apollo/client";
import { getApolloContext } from "@apollo/client/react";

import { LIVE_UPDATES } from "features/core/apollo/queries";
import type { LiveUpdate, LiveUpdateKind } from "features/core/apollo/operationTypes";
import { onLiveSocketDown } from "features/core/apollo/liveStatus";
import { createLogger } from "features/core/logError";
import { isVaultMode } from "features/vault/mode";

const logger = createLogger("liveUpdates");

/** While live, polls only as a safety net (a missed hint, a restarted worker). */
export const LIVE_SAFETY_POLL_MS = 10 * 60_000;
const RETRY_MIN_MS = 60_000;
const RETRY_MAX_MS = 15 * 60_000;
const DEBOUNCE_MS = 300;

type UpdateListener = (update: LiveUpdate) => void;

let live = false;
let subscription: { unsubscribe(): void } | null = null;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let retryDelay = RETRY_MIN_MS;
const statusListeners = new Set<() => void>();
const updateListeners = new Set<UpdateListener>();

function setLive(value: boolean): void {
  if (live === value) return;
  live = value;
  statusListeners.forEach((listener) => listener());
}

onLiveSocketDown(() => setLive(false));

function scheduleRetry(client: ApolloClient): void {
  clearTimeout(retryTimer);
  if (!updateListeners.size) return;
  retryTimer = setTimeout(() => start(client), retryDelay);
  retryDelay = Math.min(retryDelay * 2, RETRY_MAX_MS);
}

function fail(client: ApolloClient, error?: unknown): void {
  if (error) logger.log("live updates unavailable; polling", error);
  subscription?.unsubscribe();
  subscription = null;
  setLive(false);
  scheduleRetry(client);
}

function start(client: ApolloClient): void {
  if (subscription || isVaultMode()) return;
  const observable = client.subscribe({ query: LIVE_UPDATES });
  subscription = observable.subscribe({
    next: (result) => {
      if (result.error) {
        fail(client, result.error);
        return;
      }
      const update = result.data?.liveUpdates;
      if (!update) return;
      if (update.kind === "ready") {
        retryDelay = RETRY_MIN_MS;
        setLive(true);
      }
      updateListeners.forEach((listener) => listener(update));
    },
    error: (error: unknown) => fail(client, error),
    complete: () => fail(client),
  });
}

function stop(): void {
  clearTimeout(retryTimer);
  subscription?.unsubscribe();
  subscription = null;
  retryDelay = RETRY_MIN_MS;
  setLive(false);
}

function addListener(client: ApolloClient, listener: UpdateListener): () => void {
  updateListeners.add(listener);
  start(client);
  return () => {
    updateListeners.delete(listener);
    if (!updateListeners.size) stop();
  };
}

function subscribeStatus(listener: () => void): () => void {
  statusListeners.add(listener);
  return () => {
    statusListeners.delete(listener);
  };
}

/** Is the live channel up right now? */
export function useLiveStatus(): boolean {
  return useSyncExternalStore(subscribeStatus, () => live, () => false);
}

/**
 * Call `onUpdate` (debounced) when an event of one of `kinds` arrives, and on every `ready`
 * (subscribed or reconnected: catch up on anything missed). Returns whether live is up.
 */
export function useLiveUpdates(
  kinds: readonly LiveUpdateKind[],
  onUpdate: (update: LiveUpdate) => void,
  enabled = true,
): boolean {
  // Read the context directly: without an ApolloProvider (isolated renders) this just stays off.
  const client = useContext(getApolloContext()).client;
  const onUpdateRef = useRef(onUpdate);
  onUpdateRef.current = onUpdate;
  const kindsKey = kinds.join(",");

  useEffect(() => {
    if (!enabled || !client) return undefined;
    const wanted = new Set(kindsKey.split(","));
    let timer: ReturnType<typeof setTimeout> | undefined;
    const remove = addListener(client, (update) => {
      if (update.kind !== "ready" && !wanted.has(update.kind)) return;
      clearTimeout(timer);
      timer = setTimeout(() => onUpdateRef.current(update), DEBOUNCE_MS);
    });
    return () => {
      clearTimeout(timer);
      remove();
    };
  }, [client, enabled, kindsKey]);

  return useLiveStatus() && enabled && Boolean(client);
}

/** The poll interval for a surface: its normal poll while not live, a safety poll while live. */
export function livePollInterval(isLive: boolean, fallbackMs: number): number {
  return isLive ? Math.max(fallbackMs, LIVE_SAFETY_POLL_MS) : fallbackMs;
}

/** Test hook: forget the shared subscription between tests. */
export function resetLiveUpdatesForTests(): void {
  stop();
  updateListeners.clear();
  statusListeners.clear();
}
