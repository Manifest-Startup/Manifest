import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { alertOnError } from '@/core/api/errors';
import * as API from '@/core/api/operations';
import type { BmcSection, DocumentKind, Idea, IdeaSummary } from '@/core/api/types';
import { keys } from '@/core/query/keys';

export const DOCUMENTS: { kind: DocumentKind; title: string; blurb: string; symbol: 'rectangle.on.rectangle.angled' | 'list.bullet.rectangle' | 'checkmark.seal' | 'scope'; field: keyof Idea }[] = [
  { kind: 'pitch_deck', title: 'Pitch Deck', blurb: 'The story investors read first.', symbol: 'rectangle.on.rectangle.angled', field: 'pitchDeck' },
  { kind: 'product_requirements_document', title: 'Product Requirements', blurb: 'What to build, for whom, and why.', symbol: 'list.bullet.rectangle', field: 'productRequirementsDocument' },
  { kind: 'provisional_patent', title: 'Provisional Patent', blurb: 'A first draft of what is novel.', symbol: 'checkmark.seal', field: 'provisionalPatent' },
  { kind: 'similar_ideas', title: 'Landscape', blurb: 'Who else is working on this.', symbol: 'scope', field: 'similarIdeas' },
];

export const CANVAS_SECTIONS: { name: string; title: string; prompt: string }[] = [
  { name: 'key_partners', title: 'Key Partners', prompt: 'Who helps you deliver?' },
  { name: 'key_activities', title: 'Key Activities', prompt: 'What must you do brilliantly?' },
  { name: 'key_resources', title: 'Key Resources', prompt: 'What assets make it possible?' },
  { name: 'value_propositions', title: 'Value Propositions', prompt: 'Why will people choose you?' },
  { name: 'customer_relationships', title: 'Customer Relationships', prompt: 'How do you win and keep them?' },
  { name: 'channels', title: 'Channels', prompt: 'How do you reach them?' },
  { name: 'customer_segments', title: 'Customer Segments', prompt: 'Who is it for?' },
  { name: 'cost_structure', title: 'Cost Structure', prompt: 'What does it cost to run?' },
  { name: 'revenue_streams', title: 'Revenue Streams', prompt: 'How does it make money?' },
];

export function documentContent(idea: Idea | undefined, kind: DocumentKind): string | null {
  const meta = DOCUMENTS.find((d) => d.kind === kind);
  const value = idea && meta ? (idea[meta.field] as string | null) : null;
  return value?.trim() ? value : null;
}

/** Plan completeness: four documents and the canvas. */
export function planProgress(idea: Idea | undefined, canvas: BmcSection[] | undefined): number {
  if (!idea) return 0;
  const docs = DOCUMENTS.filter((d) => documentContent(idea, d.kind)).length;
  const hasCanvas = (canvas ?? []).some((s) => s.content?.trim()) || !!idea.businessModelCanvas?.trim();
  return (docs + (hasCanvas ? 1 : 0)) / 5;
}

export const useIdeas = () => useQuery({ queryKey: keys.ideas, queryFn: API.ideas });

export const useIdea = (id: string) => useQuery({ queryKey: keys.idea(id), queryFn: () => API.idea(id), enabled: !!id });

/** The list row for an idea, so the detail header paints before the full idea loads. */
export function useIdeaSummary(id: string): IdeaSummary | undefined {
  const client = useQueryClient();
  return client.getQueryData<IdeaSummary[]>(keys.ideas)?.find((i) => i.ideaId === id);
}

export const useCanvas = (id: string) => useQuery({ queryKey: keys.canvas(id), queryFn: () => API.canvas(id) });
export const useSharedIdeas = () => useQuery({ queryKey: keys.shared, queryFn: API.sharedIdeas });
export const useInvitations = () => useQuery({ queryKey: keys.invitations, queryFn: API.invitations });
export const useCollaborators = (id: string) =>
  useQuery({ queryKey: keys.collaborators(id), queryFn: () => API.collaborators(id) });
export const useVersions = (id: string) => useQuery({ queryKey: keys.versions(id), queryFn: () => API.versions(id) });
export const useCapTable = (id: string) => useQuery({ queryKey: keys.capTable(id), queryFn: () => API.capTable(id) });
export const useInvestments = (id: string) =>
  useQuery({ queryKey: keys.investments(id), queryFn: () => API.investments(id) });
export const useIdeaOwner = (id: string) => useQuery({ queryKey: keys.owner(id), queryFn: () => API.ideaOwner(id) });

function toSummary(idea: Idea): IdeaSummary {
  return {
    ideaId: idea.ideaId,
    userId: idea.userId,
    title: idea.title,
    description: idea.description,
    hasDescription: !!idea.description?.trim(),
    createdAt: idea.createdAt,
    isPublished: idea.isPublished,
    generatedAssetCount: DOCUMENTS.filter((d) => documentContent(idea, d.kind)).length,
  };
}

/** Keeps the list in step with a changed idea without a refetch. */
function useSyncIdea() {
  const client = useQueryClient();
  return (idea: Idea) => {
    client.setQueryData(keys.idea(idea.ideaId), idea);
    client.setQueryData<IdeaSummary[]>(keys.ideas, (list) => {
      if (!list) return [toSummary(idea)];
      const exists = list.some((item) => item.ideaId === idea.ideaId);
      return exists ? list.map((item) => (item.ideaId === idea.ideaId ? toSummary(idea) : item)) : [toSummary(idea), ...list];
    });
  };
}

export function useCreateIdea() {
  const sync = useSyncIdea();
  return useMutation({
    mutationFn: ({ title, description }: { title: string; description: string | null }) => API.createIdea(title, description),
    onSuccess: sync,
  });
}

export function useUpdateIdea(id: string) {
  const sync = useSyncIdea();
  return useMutation({
    mutationFn: (patch: { title?: string; description?: string; skills?: string[] }) => API.updateIdea(id, patch),
    onSuccess: sync,
  });
}

export function useDeleteIdea() {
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

export function useTogglePublish(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => API.togglePublish(id),
    onSuccess: ({ isPublished }) => {
      client.setQueryData<Idea>(keys.idea(id), (idea) => (idea ? { ...idea, isPublished } : idea));
      client.setQueryData<IdeaSummary[]>(keys.ideas, (list) => list?.map((i) => (i.ideaId === id ? { ...i, isPublished } : i)));
    },
  });
}

export function useGenerateDocument(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ kind, description }: { kind: DocumentKind; description: string }) => API.generateDocument(kind, id, description),
    onSuccess: (content, { kind }) => {
      const meta = DOCUMENTS.find((d) => d.kind === kind);
      if (meta) client.setQueryData<Idea>(keys.idea(id), (idea) => (idea ? { ...idea, [meta.field]: content } : idea));
      void client.invalidateQueries({ queryKey: keys.ideas });
    },
  });
}

export function useSaveDocument(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ kind, content }: { kind: DocumentKind; content: string }) => API.saveDocument(id, kind, content),
    onSuccess: (_r, { kind, content }) => {
      const meta = DOCUMENTS.find((d) => d.kind === kind);
      if (meta) client.setQueryData<Idea>(keys.idea(id), (idea) => (idea ? { ...idea, [meta.field]: content } : idea));
    },
  });
}

function replaceSection(list: BmcSection[] | undefined, saved: BmcSection): BmcSection[] {
  const sections = list ?? [];
  return sections.some((s) => s.sectionName === saved.sectionName)
    ? sections.map((s) => (s.sectionName === saved.sectionName ? saved : s))
    : [...sections, saved];
}

export function useSaveCanvasSection(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ section, content }: { section: string; content: string }) => API.saveCanvasSection(id, section, content),
    onSuccess: (saved) => client.setQueryData<BmcSection[]>(keys.canvas(id), (list) => replaceSection(list, saved)),
  });
}

export function useRegenerateCanvasSection(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (section: string) => API.regenerateCanvasSection(id, section),
    onSuccess: (saved) => client.setQueryData<BmcSection[]>(keys.canvas(id), (list) => replaceSection(list, saved)),
  });
}

export function useRegenerateCanvas(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => API.regenerateCanvas(id),
    onSuccess: (sections) => client.setQueryData(keys.canvas(id), sections),
  });
}

export function useRespondToInvitation() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ ideaId, accept }: { ideaId: string; accept: boolean }) => API.respondToInvitation(ideaId, accept),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: keys.invitations });
      void client.invalidateQueries({ queryKey: keys.shared });
    },
  });
}

export function useInvite(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ email, role }: { email: string; role: string }) => API.invite(id, email, role),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.collaborators(id) }),
  });
}

export function useRemoveCollaborator(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) => API.removeCollaborator(id, userId),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.collaborators(id) }),
  });
}

export function useCreateVersion(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (summary: string | null) => API.createVersion(id, summary),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.versions(id) }),
  });
}

export function useRestoreVersion(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (versionId: string) => API.restoreVersion(id, versionId),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: keys.idea(id) });
      void client.invalidateQueries({ queryKey: keys.versions(id) });
      void client.invalidateQueries({ queryKey: keys.ideas });
    },
  });
}
