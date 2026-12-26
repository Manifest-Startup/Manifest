import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery } from "@apollo/client/react";

import { client } from "features/core/apollo/client";
import { GET_DOCUMENT_GENERATION, GET_IDEA_DOCUMENTS, GET_PROVISIONAL_PATENT } from "features/core/apollo/queries";
import { livePollInterval, useLiveUpdates } from "features/core/live/useLiveUpdates";
import { logError } from "features/core/logError";
import type { DocumentGenerationState } from "../components/display/DocumentGenerationNotice";

export type GeneratedDocumentKey =
  | "business_model_canvas"
  | "pitch_deck"
  | "product_requirements_document"
  | "provisional_patent";

const POLL_MS = 5000;

/**
 * How the drafting of an idea's documents is going, as the server knows it: still right after a
 * reload, in another tab or on another device. Every document that gets saved is fetched at once,
 * so a drafted one opens and is never asked for again.
 */
export function useDocumentGeneration(ideaId: string | null, shown: boolean) {
  const [polling, setPolling] = useState(false);
  const enabled = Boolean(ideaId && shown);
  const { data, refetch } = useQuery(GET_DOCUMENT_GENERATION, {
    variables: { ideaId: ideaId ?? "" },
    skip: !enabled,
    fetchPolicy: "cache-and-network",
    errorPolicy: "ignore",
    pollInterval: polling ? POLL_MS : 0,
  });
  const run = (enabled && data?.documentGeneration) || null;
  const active = run?.status === "queued" || run?.status === "running";
  // A refresh cut short (the page closed, the network dropped) is retried by the next update or poll.
  const refreshStatus = useCallback(async () => {
    try {
      await refetch();
    } catch (error) {
      if ((error as Error)?.name !== "AbortError") logError("Failed to refresh document drafting", error, { ideaId });
    }
  }, [refetch, ideaId]);
  const live = useLiveUpdates(["generation", "documents"], () => void refreshStatus(), enabled);
  useEffect(() => setPolling(active && livePollInterval(live, POLL_MS) === POLL_MS), [active, live]);

  // What the run has saved so far; when it grows, the documents here are out of date.
  const progress = run ? `${run.id}:${run.status}:${run.savedDocuments.join()}` : "";
  const [fetched, setFetched] = useState("");
  const refreshDocuments = useCallback(async () => {
    if (!ideaId) return;
    const options = { variables: { ideaId }, fetchPolicy: "network-only" as const };
    try {
      await Promise.all([
        client.query({ query: GET_IDEA_DOCUMENTS, ...options }),
        client.query({ query: GET_PROVISIONAL_PATENT, ...options }),
      ]);
    } catch (error) {
      logError("Failed to fetch drafted documents", error, { ideaId });
    }
  }, [ideaId]);
  useEffect(() => {
    if (!progress) return undefined;
    let current = true;
    void refreshDocuments().then(() => {
      if (current) setFetched(progress);
    });
    return () => {
      current = false;
    };
  }, [progress, refreshDocuments]);

  // Between pressing Generate (or saving the note) and the server's first answer.
  const [starting, setStarting] = useState<string | null>(null);
  const startingRef = useRef(starting);
  startingRef.current = starting;
  /** Run `begin` (it starts the drafting) and show it as drafting straight away. */
  const track = useCallback(
    async (begin: () => Promise<boolean>): Promise<boolean> => {
      setStarting(ideaId);
      try {
        const started = await begin();
        if (started) await refreshStatus();
        return started;
      } finally {
        if (startingRef.current === ideaId) setStarting(null);
      }
    },
    [ideaId, refreshStatus],
  );

  const stateFor = (key: GeneratedDocumentKey, hasDocument: boolean): DocumentGenerationState | null => {
    const startedAt = run?.createdAt ? Date.parse(run.createdAt) || Date.now() : Date.now();
    const drafting = { startedAt, mode: hasDocument ? ("refresh" as const) : ("initial" as const) };
    if (starting === ideaId && ideaId && !hasDocument) return { ...drafting, startedAt: Date.now() };
    if (!run) return null;
    const saved = run.savedDocuments.includes(key);
    // Saved, and on its way here.
    if (saved) return !hasDocument && fetched !== progress ? drafting : null;
    return active && run.documentTypes.includes(key) ? drafting : null;
  };

  const problemFor = (key: GeneratedDocumentKey): string | null =>
    run?.status === "failed" && (run.failedDocuments.includes(key) || !run.failedDocuments.length) ? run.errorMessage : null;

  return { stateFor, problemFor, track, refreshDocuments, refreshStatus };
}
