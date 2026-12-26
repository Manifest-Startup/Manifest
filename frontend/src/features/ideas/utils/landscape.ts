import type { ApolloClient } from "@apollo/client";
import { IDEA_LANDSCAPE } from "features/core/apollo/queries";
import { landscapeVar, type LandscapeEntry } from "features/core/apollo/localState";
import type { LandscapeItem } from "features/core/apollo/operationTypes";
import { logError } from "features/core/logError";

export const plainNoteText = (html: string) =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const emptyEntry = (): LandscapeEntry => ({ loading: false, error: null, data: null });

export const getLandscapeEntry = (state: Record<string, LandscapeEntry>, ideaId?: string | null) =>
  (ideaId && state[ideaId]) || emptyEntry();

const patch = (ideaId: string, next: Partial<LandscapeEntry>) => {
  const all = landscapeVar();
  landscapeVar({ ...all, [ideaId]: { ...getLandscapeEntry(all, ideaId), ...next } });
};

const latestRequest = new Map<string, number>();

/** This idea's market research: saved with it, and redone by the server when the note changes. */
export async function refreshLandscape(
  client: ApolloClient,
  ideaId: string,
  { text, title = "" }: { text: string; title?: string },
): Promise<void> {
  const plain = plainNoteText(text);
  if (plain.length < 10) return;

  // An older, slower answer must not replace a newer one.
  const request = (latestRequest.get(ideaId) ?? 0) + 1;
  latestRequest.set(ideaId, request);
  const current = () => latestRequest.get(ideaId) === request;

  patch(ideaId, { loading: true, error: null });
  try {
    const { data } = await client.query({
      query: IDEA_LANDSCAPE,
      variables: { text: plain, title, ideaId },
      fetchPolicy: "network-only",
    });
    if (current()) patch(ideaId, { loading: false, data: data?.ideaLandscape ?? null });
  } catch (error) {
    logError("Failed to load similar ideas", error);
    if (current()) patch(ideaId, { loading: false, error: error instanceof Error ? error.message : String(error) });
  }
}

// Which source leads each round: closest-to-product sources first, background last.
const SOURCE_ORDER = [
  "AI brief",
  "Manifest",
  "App Store",
  "Hacker News",
  "SEC EDGAR",
  "GitHub",
  "App Store reviews",
  "Hacker News comments",
  "US Census",
  "OpenAlex",
  "USAspending",
  "Wikipedia page views",
  "ClinicalTrials.gov",
  "npm",
  "Federal Register",
  "openFDA",
  "European Patent Office",
  "Wikipedia",
];

/**
 * One list, mixed: take each source's best remaining result in turn, so the first
 * few rows show a product, a launch, a paper and a published idea together.
 */
export const mixResults = (items: LandscapeItem[]): LandscapeItem[] => {
  const bySource = new Map<string, LandscapeItem[]>();
  for (const item of items) {
    const list = bySource.get(item.source) ?? [];
    list.push(item);
    bySource.set(item.source, list);
  }
  const rank = (source: string) => {
    const index = SOURCE_ORDER.indexOf(source);
    return index === -1 ? SOURCE_ORDER.length : index;
  };
  const queues = [...bySource.entries()].sort(([a], [b]) => rank(a) - rank(b)).map(([, list]) => [...list]);
  const mixed: LandscapeItem[] = [];
  while (queues.some((queue) => queue.length)) {
    for (const queue of queues) {
      const next = queue.shift();
      if (next) mixed.push(next);
    }
  }
  return mixed;
};
