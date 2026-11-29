/**
 * Socket-down signal from the lazily loaded graphql-ws client (`liveSocket.ts`) to the live
 * updates manager (`features/core/live`). Tiny on purpose: it is part of the boot bundle.
 */
type Listener = () => void;

const listeners = new Set<Listener>();

export function onLiveSocketDown(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function markLiveSocketDown(): void {
  listeners.forEach((listener) => listener());
}
