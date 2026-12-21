import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { alertOnError } from '@/core/api/errors';
import * as API from '@/core/api/operations';
import type { Memory } from '@/core/api/types';
import { keys } from '@/core/query/keys';

export const useMemories = () => useQuery({ queryKey: keys.memories, queryFn: API.memories });

export function useUpdateMemory() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, text }: { id: string; text: string }) => API.updateMemory(id, text),
    onSuccess: (memory) => client.setQueryData<Memory[]>(keys.memories, (list) => list?.map((m) => (m.id === memory.id ? memory : m))),
  });
}

/** Forgets at once and puts it back if the server says no. */
export function useForgetMemory() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => API.forgetMemory(id),
    onMutate: async (id) => {
      await client.cancelQueries({ queryKey: keys.memories });
      const previous = client.getQueryData<Memory[]>(keys.memories);
      client.setQueryData<Memory[]>(keys.memories, (list) => list?.filter((m) => m.id !== id));
      return { previous };
    },
    onError: (e, _id, context) => {
      client.setQueryData(keys.memories, context?.previous);
      alertOnError('Could not forget that')(e);
    },
  });
}

// Spend changes as the person uses AI elsewhere, so it is never kept on disk.
export const useSpend = () => useQuery({ queryKey: keys.spend, queryFn: API.costDashboard, meta: { persist: false } });

export function useSetCap() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: API.setCostCap,
    onSuccess: () => client.invalidateQueries({ queryKey: keys.spend }),
    onError: alertOnError('Could not change your limit'),
  });
}
