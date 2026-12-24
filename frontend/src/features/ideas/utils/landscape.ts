import type { ApolloClient } from "@apollo/client";
import { IDEA_LANDSCAPE } from "features/core/apollo/queries";
import { landscapeVar, type LandscapeEntry, type LandscapeTurn } from "features/core/apollo/localState";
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

/** Search public sources for ideas like this note (no AI key needed). */
export async function refreshLandscape(
  client: ApolloClient,
  ideaId: string,
  { text, title = "" }: { text: string; title?: string },
): Promise<void> {
  const plain = plainNoteText(text);
  if (plain.length < 10) return;

  patch(ideaId, { loading: true, error: null, text: plain });
  try {
    const { data } = await client.query({
      query: IDEA_LANDSCAPE,
      variables: { text: plain, title },
      fetchPolicy: "network-only",
    });
    patch(ideaId, { loading: false, data: data?.ideaLandscape ?? null });
  } catch (error) {
    logError("Failed to load similar ideas", error);
    patch(ideaId, { loading: false, error: error instanceof Error ? error.message : String(error) });
  }
}

/** Ask a follow-up about an idea's landscape; the note and earlier questions go with it. */
export async function askLandscape(client: ApolloClient, ideaId: string, question: string): Promise<void> {
  const asked = question.trim();
  const { text, thread = [] } = getLandscapeEntry(landscapeVar(), ideaId);
  if (!asked || !text || thread.some((turn) => turn.loading)) return;

  // A question asked again (after an error) replaces its earlier try.
  const before = thread.filter((turn) => turn.question !== asked);
  const show = (turn: Omit<LandscapeTurn, "question">) =>
    patch(ideaId, { thread: [...before, { question: asked, ...turn }] });
  show({ loading: true, error: null, data: null });
  try {
    const { data } = await client.query({
      query: IDEA_LANDSCAPE,
      variables: { text, question: asked, earlier: before.slice(-3).map((turn) => turn.question) },
      fetchPolicy: "network-only",
    });
    show({ loading: false, error: null, data: data?.ideaLandscape ?? null });
  } catch (error) {
    logError("Failed to answer a landscape question", error);
    show({ loading: false, error: "That didn't go through. Try asking again.", data: null });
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
