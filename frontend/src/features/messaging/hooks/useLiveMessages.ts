import { useCallback } from "react";
import { useApolloClient } from "@apollo/client/react";

import { GET_INBOX_CONVERSATION, GET_MY_INBOX, GET_UNREAD_MESSAGE_COUNT } from "features/core/apollo/queries";
import { useLiveUpdates } from "features/core/live/useLiveUpdates";
import { useOpenMediaRealtime } from "features/open-media/useOpenMediaRealtime";

/** Fallback poll for message lists when Realtime is unavailable (Realtime does the live work). */
export const MESSAGES_FALLBACK_POLL_MS = 5 * 60_000;

/**
 * Refetch the inbox, open threads and the unread badge whenever a message changes: Open
 * Media's Realtime reports it directly, Manifest's own live updates (docs/REALTIME.md) relay
 * its webhooks and this person's sends from other tabs. Returns whether Manifest's channel is up.
 */
export function useLiveMessages(enabled: boolean): boolean {
  const client = useApolloClient();
  const refresh = useCallback(() => {
    void client.refetchQueries({
      include: [GET_MY_INBOX, GET_INBOX_CONVERSATION, GET_UNREAD_MESSAGE_COUNT],
    });
  }, [client]);
  useOpenMediaRealtime(enabled, refresh);
  return useLiveUpdates(["messages"], refresh, enabled);
}
