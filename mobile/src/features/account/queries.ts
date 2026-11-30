import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import * as API from '@/core/api/operations';
import { useSession } from '@/core/auth/session';
import { keys } from '@/core/query/keys';

// Key status and device sessions are never written to disk.
const memoryOnly = { persist: false };

export const useAIKeyStatus = () => useQuery({ queryKey: keys.aiKey, queryFn: API.aiKeyStatus, meta: memoryOnly });
export const useSessions = () => useQuery({ queryKey: keys.sessions, queryFn: API.sessions, meta: memoryOnly });
export const useOpenMediaLink = () => useQuery({ queryKey: keys.openMedia, queryFn: API.openMediaLink, meta: memoryOnly });
export const useSocialStats = (userId: string | undefined) =>
  useQuery({ queryKey: keys.social(userId ?? ''), queryFn: () => API.socialStats(userId ?? ''), enabled: !!userId });

export function useSaveAIKey() {
  const client = useQueryClient();
  return useMutation({ mutationFn: API.saveAIKey, onSuccess: (status) => client.setQueryData(keys.aiKey, status) });
}

export function useRemoveAIKey() {
  const client = useQueryClient();
  return useMutation({ mutationFn: API.removeAIKey, onSuccess: (status) => client.setQueryData(keys.aiKey, status) });
}

export function useUpdateAccount() {
  const { setUser } = useSession();
  return useMutation({ mutationFn: API.updateAccount, onSuccess: setUser });
}

export function useRevokeSession() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: API.revokeSession,
    onSuccess: () => client.invalidateQueries({ queryKey: keys.sessions }),
  });
}

export function useRevokeOtherSessions() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: API.revokeOtherSessions,
    onSuccess: () => client.invalidateQueries({ queryKey: keys.sessions }),
  });
}

export const useRequestDeletion = () => useMutation({ mutationFn: API.requestAccountDeletion });
export const useSubmitFeedback = () => useMutation({ mutationFn: API.submitFeedback });
