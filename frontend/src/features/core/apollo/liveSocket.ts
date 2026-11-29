/**
 * The graphql-ws client behind the Apollo split link (docs/REALTIME.md). Loaded on demand by
 * `client.ts` the first time something subscribes, so it never lands in the boot bundle.
 *
 * Browsers authenticate the socket with the session cookie (the server also checks Origin).
 * 4403 (signed out / foreign origin) and 4406 (subscriptions switched off on the server) are
 * final: the subscription errors and callers stay on their polling fallback.
 */
import { GraphQLWsLink } from "@apollo/client/link/subscriptions";
import { createClient } from "graphql-ws";

import { markLiveSocketDown } from "./liveStatus";

const FATAL_CLOSE_CODES = new Set([4403, 4406]);

export function liveSocketUrl(httpUri: string, location: Pick<Location, "protocol" | "host">): string {
  if (/^https?:\/\//i.test(httpUri)) return httpUri.replace(/^http/i, "ws");
  const scheme = location.protocol === "https:" ? "wss" : "ws";
  return `${scheme}://${location.host}${httpUri.startsWith("/") ? "" : "/"}${httpUri}`;
}

let link: GraphQLWsLink | null = null;

export function liveWsLink(httpUri: string): GraphQLWsLink {
  if (link) return link;
  const client = createClient({
    url: liveSocketUrl(httpUri, window.location),
    lazy: true,
    lazyCloseTimeout: 10_000,
    keepAlive: 25_000, // under the ~100 s idle limit of proxies on the way
    retryAttempts: 5,
    shouldRetry: (event) => {
      const code = (event as CloseEvent | undefined)?.code;
      return !(typeof code === "number" && FATAL_CLOSE_CODES.has(code));
    },
    on: { closed: () => markLiveSocketDown() },
  });
  link = new GraphQLWsLink(client);
  return link;
}
