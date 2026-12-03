import type { ApolloClient } from "@apollo/client";
import { IDEA_LANDSCAPE } from "features/core/apollo/queries";
import { landscapeVar, type LandscapeEntry } from "features/core/apollo/localState";
import type { LandscapeItem } from "features/core/apollo/operationTypes";
import { logError } from "features/core/logError";

/** The kinds of result, in the order the founder reads them. */
export const LANDSCAPE_KINDS: Array<{ id: string; label: string; one: string }> = [
  { id: "product", label: "Products", one: "Product" },
  { id: "idea", label: "Manifest", one: "Idea on Manifest" },
  { id: "research", label: "Papers", one: "Paper" },
  { id: "discussion", label: "Threads", one: "Thread" },
  { id: "concept", label: "Concepts", one: "Concept" },
];

export const kindLabel = (kind: string) => LANDSCAPE_KINDS.find((k) => k.id === kind)?.one ?? "Result";

export const plainNoteText = (html: string) =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const emptyEntry = (): LandscapeEntry => ({ loading: false, error: null, data: null, customQuery: "" });

export const getLandscapeEntry = (state: Record<string, LandscapeEntry>, ideaId?: string | null) =>
  (ideaId && state[ideaId]) || emptyEntry();

const patch = (ideaId: string, next: Partial<LandscapeEntry>) => {
  const all = landscapeVar();
  landscapeVar({ ...all, [ideaId]: { ...getLandscapeEntry(all, ideaId), ...next } });
};

// Last note text per idea, so a custom search can fall back to it and "reset" can re-run.
const lastText = new Map<string, { text: string; title: string }>();

/**
 * Search the public landscape for an idea. With no `query`, terms come from the note;
 * a founder's own search sticks until they reset it.
 */
export async function refreshLandscape(
  client: ApolloClient,
  ideaId: string,
  options: { text?: string; title?: string; query?: string | null } = {},
): Promise<void> {
  const remembered = lastText.get(ideaId) ?? { text: "", title: "" };
  const text = options.text !== undefined ? plainNoteText(options.text) : remembered.text;
  const title = options.title ?? remembered.title;
  lastText.set(ideaId, { text, title });

  const current = getLandscapeEntry(landscapeVar(), ideaId);
  const customQuery = options.query !== undefined ? (options.query ?? "").trim() : current.customQuery;
  if (!customQuery && text.length < 10) return;

  patch(ideaId, { loading: true, error: null, customQuery });
  try {
    const { data } = await client.query({
      query: IDEA_LANDSCAPE,
      variables: { text, title, query: customQuery || null },
      fetchPolicy: "network-only",
    });
    patch(ideaId, { loading: false, data: data?.ideaLandscape ?? null });
  } catch (error) {
    logError("Failed to load the idea landscape", error);
    patch(ideaId, { loading: false, error: error instanceof Error ? error.message : String(error) });
  }
}

export const countByKind = (items: LandscapeItem[]) =>
  items.reduce<Record<string, number>>((acc, item) => {
    acc[item.kind] = (acc[item.kind] || 0) + 1;
    return acc;
  }, {});

const kindRank = (kind: string) => {
  const index = LANDSCAPE_KINDS.findIndex((k) => k.id === kind);
  return index === -1 ? LANDSCAPE_KINDS.length : index;
};

/** Products first, then ideas on Manifest, papers, threads and concepts (stable within a kind). */
export const sortByKind = (items: LandscapeItem[]) =>
  items.map((item, index) => ({ item, index }))
    .sort((a, b) => kindRank(a.item.kind) - kindRank(b.item.kind) || a.index - b.index)
    .map(({ item }) => item);

/** A few strong matches from different sources, for the note's strip. */
export const highlights = (items: LandscapeItem[], count = 4) => {
  const picked: LandscapeItem[] = [];
  const sorted = sortByKind(items);
  for (const item of sorted) {
    if (picked.length < count && !picked.some((p) => p.source === item.source)) picked.push(item);
  }
  for (const item of sorted) {
    if (picked.length < count && !picked.includes(item)) picked.push(item);
  }
  return picked;
};
