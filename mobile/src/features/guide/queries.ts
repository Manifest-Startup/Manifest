import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import * as API from '@/core/api/operations';
import type { GuideSession } from '@/core/api/types';
import { keys } from '@/core/query/keys';

import { latestFor } from './guide';

/** Resumes the idea's latest guide conversation, or starts one. */
async function openGuide(ideaId: string): Promise<GuideSession> {
  const existing = latestFor(ideaId, await API.guideSessions());
  return existing ?? API.startGuide(ideaId);
}

export function useGuide(ideaId: string) {
  // Starting a conversation spends the person's AI key, so never retry it behind their back.
  return useQuery({ queryKey: keys.guide(ideaId), queryFn: () => openGuide(ideaId), retry: false, staleTime: 60_000 });
}

/** Sends a reply; the server answers with the whole updated conversation. */
export function useReplyToGuide(ideaId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ sessionId, message }: { sessionId: string; message: string }) => API.continueGuide(sessionId, message),
    onSuccess: (session) => client.setQueryData(keys.guide(ideaId), session),
  });
}

/** Starts a fresh conversation about the same idea (after a finished one). */
export function useRestartGuide(ideaId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => API.startGuide(ideaId),
    onSuccess: (session) => client.setQueryData(keys.guide(ideaId), session),
  });
}
