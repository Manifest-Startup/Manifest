import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { alertOnError } from '@/core/api/errors';
import * as API from '@/core/api/operations';
import type { Idea, IdeaSummary } from '@/core/api/types';
import { keys } from '@/core/query/keys';
import { parseDate } from '@/design/format';

/**
 * Ideas are notes. They live in the same `ideas` table the web app and the vault folder
 * use (Manifest/Ideas/<Title>.md, ADR 0011), so a note typed here shows up in both.
 */
export const useNotes = () => useQuery({ queryKey: keys.ideas, queryFn: API.ideas });
export const useSharedNotes = () => useQuery({ queryKey: keys.shared, queryFn: API.sharedIdeas });
export const useNote = (id: string | null) =>
  useQuery({ queryKey: keys.idea(id ?? ''), queryFn: () => API.idea(id!), enabled: !!id });
export const useNoteOwner = (id: string, enabled: boolean) =>
  useQuery({ queryKey: keys.owner(id), queryFn: () => API.ideaOwner(id), enabled });

/** The list row for a note, so the editor paints before the full note loads. */
export function useCachedNote(id: string | null): IdeaSummary | undefined {
  const client = useQueryClient();
  return id ? client.getQueryData<IdeaSummary[]>(keys.ideas)?.find((i) => i.ideaId === id) : undefined;
}

/** Most recently edited first, like Apple Notes. */
export function byRecent(a: IdeaSummary, b: IdeaSummary): number {
  const time = (n: IdeaSummary) => parseDate(n.updatedAt ?? n.createdAt)?.getTime() ?? 0;
  return time(b) - time(a);
}

/** Keeps the list in step with a saved note without a refetch. */
function useRemember() {
  const client = useQueryClient();
  return (idea: Idea) => {
    client.setQueryData(keys.idea(idea.ideaId), idea);
    client.setQueryData<IdeaSummary[]>(keys.ideas, (list) => {
      const summary: IdeaSummary = {
        ideaId: idea.ideaId,
        userId: idea.userId,
        title: idea.title,
        description: idea.description,
        createdAt: idea.createdAt,
        updatedAt: idea.updatedAt ?? new Date().toISOString(),
      };
      const rest = (list ?? []).filter((i) => i.ideaId !== idea.ideaId);
      return [summary, ...rest];
    });
  };
}

export interface NoteDraft {
  title: string;
  /** HTML, as the web editor stores it. */
  description: string;
}

/** Creates the note on its first save and updates it after that. */
export function useSaveNote() {
  const remember = useRemember();
  return useMutation({
    mutationFn: ({ id, draft }: { id: string | null; draft: NoteDraft }) =>
      id ? API.updateIdea(id, draft) : API.createIdea(draft.title, draft.description || null),
    onSuccess: remember,
  });
}

export const useUpvote = () => useMutation({ mutationFn: (id: string) => API.upvote(id) });

export function useDeleteNote() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => API.deleteIdea(id),
    onMutate: async (id) => {
      await client.cancelQueries({ queryKey: keys.ideas });
      const previous = client.getQueryData<IdeaSummary[]>(keys.ideas);
      client.setQueryData<IdeaSummary[]>(keys.ideas, (list) => list?.filter((i) => i.ideaId !== id));
      return { previous };
    },
    onError: (e, _id, context) => {
      client.setQueryData(keys.ideas, context?.previous);
      alertOnError('Could not delete the idea')(e);
    },
    onSuccess: (_r, id) => client.removeQueries({ queryKey: keys.idea(id) }),
  });
}

/** Group headings Apple Notes uses: Today, Yesterday, Previous 7 Days, Previous 30 Days, then months. */
export function sectionFor(raw: string | null | undefined, now = new Date()): string {
  const date = parseDate(raw);
  if (!date) return 'Earlier';
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const day = 86_400_000;
  const t = date.getTime();
  if (t >= startOfToday) return 'Today';
  if (t >= startOfToday - day) return 'Yesterday';
  if (t >= startOfToday - 7 * day) return 'Previous 7 Days';
  if (t >= startOfToday - 30 * day) return 'Previous 30 Days';
  return date.getFullYear() === now.getFullYear()
    ? date.toLocaleDateString(undefined, { month: 'long' })
    : String(date.getFullYear());
}

/** The short date on a row: a time today, a weekday this week, otherwise a date. */
export function rowDate(raw: string | null | undefined, now = new Date()): string {
  const date = parseDate(raw);
  if (!date) return '';
  const diff = now.getTime() - date.getTime();
  if (date.toDateString() === now.toDateString()) return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (diff < 7 * 86_400_000) return date.toLocaleDateString(undefined, { weekday: 'long' });
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'numeric', year: '2-digit' });
}
