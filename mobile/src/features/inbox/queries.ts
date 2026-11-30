import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import * as API from '@/core/api/operations';
import type { InboxConversation, InboxItem, InboxThread } from '@/core/api/types';
import { randomToken } from '@/core/auth/pkce';
import { keys } from '@/core/query/keys';

/** Polls only while a screen that shows it is mounted and the app is active. */
export const useInbox = (enabled = true) =>
  useQuery({ queryKey: keys.inbox, queryFn: API.inbox, refetchInterval: 20_000, enabled });

/** The backend's "connect Open Media first" error, which the Connect card already explains. */
export const isNotLinkedError = (message: string) => /open media isn.t linked|not linked/i.test(message);

export const useUnreadCount = (enabled = true) =>
  useQuery({ queryKey: keys.unread, queryFn: API.unreadCount, refetchInterval: 30_000, enabled });

export const useThread = (id: string) =>
  useQuery({ queryKey: keys.thread(id), queryFn: () => API.thread(id), refetchInterval: 8_000 });

export function useMarkRead() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => API.markRead(id),
    onMutate: (id) => {
      let cleared = 0;
      client.setQueryData<InboxConversation[]>(keys.inbox, (list) =>
        list?.map((c) => {
          if (c.conversationId !== id) return c;
          cleared = c.unreadCount;
          return { ...c, unreadCount: 0 };
        }),
      );
      client.setQueryData<number>(keys.unread, (n) => Math.max(0, (n ?? 0) - cleared));
    },
  });
}

/** Optimistic send: the bubble appears at once and is replaced by the server's copy. */
export function useReply(conversationId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ text, clientId }: { text: string; clientId: string }) => API.reply(conversationId, text, clientId),
    onMutate: async ({ text, clientId }) => {
      await client.cancelQueries({ queryKey: keys.thread(conversationId) });
      const now = new Date().toISOString();
      const pending: InboxItem = {
        kind: 'message',
        key: `pending-${clientId}`,
        at: now,
        messageId: null,
        isMine: true,
        senderName: null,
        sentAt: now,
        subject: null,
        body: [{ text, url: null }],
        attachmentCount: 0,
        quotedHistoryHidden: false,
        groupStart: true,
        groupEnd: true,
      };
      client.setQueryData<InboxThread>(keys.thread(conversationId), (thread) =>
        thread ? { ...thread, items: [...thread.items, pending] } : thread,
      );
      client.setQueryData<InboxConversation[]>(keys.inbox, (list) =>
        list?.map((c) => (c.conversationId === conversationId ? { ...c, preview: text, lastMessageAt: now } : c)),
      );
      return { key: pending.key };
    },
    onError: (_e, _v, context) => {
      client.setQueryData<InboxThread>(keys.thread(conversationId), (thread) =>
        thread ? { ...thread, items: thread.items.filter((i) => i.key !== context?.key) } : thread,
      );
    },
    onSettled: () => client.invalidateQueries({ queryKey: keys.thread(conversationId) }),
  });
}

export const newClientId = () => randomToken(12);

export function useStartConversation() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, ideaId }: { userId: string; ideaId: string | null }) => API.startConversation(userId, ideaId),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.inbox }),
  });
}
