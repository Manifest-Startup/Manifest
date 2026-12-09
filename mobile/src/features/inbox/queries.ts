import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import * as API from '@/core/api/operations';
import type { InboxConversation } from '@/core/api/types';
import * as Crypto from 'expo-crypto';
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

export type OutboxState = 'sending' | 'sent' | 'failed';

/** A message you sent that the server's copy of the thread doesn't show yet. */
export interface OutboxItem {
  clientId: string;
  text: string;
  at: string;
  state: OutboxState;
}

/**
 * Optimistic send. Bubbles live here, not in the thread's cache, so the thread's regular refresh
 * can't wipe a message that is still sending or failed. Retrying reuses the client id, so the
 * server never delivers it twice. Sent ones stay listed so the server's copy can take over their bubble.
 */
export function useOutbox(conversationId: string) {
  const client = useQueryClient();
  const [items, setItems] = useState<OutboxItem[]>([]);
  const update = (clientId: string, state: OutboxState) =>
    setItems((list) => list.map((item) => (item.clientId === clientId ? { ...item, state } : item)));

  const deliver = async (item: OutboxItem) => {
    update(item.clientId, 'sending');
    try {
      await API.reply(conversationId, item.text, item.clientId);
      update(item.clientId, 'sent');
      void client.invalidateQueries({ queryKey: keys.thread(conversationId) });
      void client.invalidateQueries({ queryKey: keys.inbox });
      return true;
    } catch {
      update(item.clientId, 'failed');
      return false;
    }
  };

  const send = (text: string) => {
    const item: OutboxItem = { clientId: newClientId(), text, at: new Date().toISOString(), state: 'sending' };
    setItems((list) => [...list, item]);
    client.setQueryData<InboxConversation[]>(keys.inbox, (list) =>
      list?.map((c) => (c.conversationId === conversationId ? { ...c, preview: text, lastMessageAt: item.at } : c)),
    );
    return deliver(item);
  };

  const retry = (clientId: string) => {
    const item = items.find((other) => other.clientId === clientId);
    return item ? deliver(item) : Promise.resolve(false);
  };

  return { items, send, retry };
}

/** A send's retry id: Open Media takes it as the Idempotency-Key, which must be a UUID. */
export const newClientId = () => Crypto.randomUUID();

export function useStartConversation() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, ideaId }: { userId: string; ideaId: string | null }) => API.startConversation(userId, ideaId),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.inbox }),
  });
}

/** New message: people on Open Media matching what you typed (two characters or more). */
export const usePeopleSearch = (query: string) => {
  const q = query.trim().replace(/^@/, '');
  return useQuery({
    queryKey: keys.people(q.toLowerCase()),
    queryFn: () => API.findPeopleToMessage(q),
    enabled: q.length >= 2,
    staleTime: 60_000,
    placeholderData: (previous) => previous,
  });
};

export function useMessagePerson() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (handle: string) => API.messagePerson(handle),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.inbox }),
  });
}
