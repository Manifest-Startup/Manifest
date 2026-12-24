import React, { Suspense, lazy, useRef, useEffect, useMemo, useState } from "react";
import debounce from "lodash.debounce";
import { useWarnBeforeUnload } from "features/core/unsaved/useWarnBeforeUnload";
import throttle from "lodash/throttle";
import { Navigate, useParams, useSearchParams } from "react-router-dom";
// The rich-text editor (TipTap/ProseMirror, ~100 KB gzipped) is only needed on
// the Note view; generated documents are read-only, so load it on demand and
// warm it in idle time so opening the Note view stays instant.
const loadTextArea = () => import("features/common-ui/TextArea");
const TextArea = lazy(loadTextArea);
// The note's voice orb (dictation + the voice agent); its Pipecat client loads on first tap.
const NoteDictationOrb = lazy(() => import("features/voice/NoteDictationOrb"));
// The canvas view carries the integrations catalogue (icons for suggested
// partner tools), so it loads only when that tab opens.
const BusinessModelCanvasDisplay = lazy(() =>
  import("./display/BusinessModelCanvasDisplay").then((module) => ({ default: module.BusinessModelCanvasDisplay }))
);
const warmTextArea = () => {
  const run = () => { void loadTextArea(); };
  if (typeof window !== "undefined" && "requestIdleCallback" in window) {
    window.requestIdleCallback(run, { timeout: 4000 });
  } else {
    setTimeout(run, 1500);
  }
};

// Collaboration components
import { ShareButton, VersionButton } from "features/collaboration";

// Services
import { useMutation, useQuery, useReactiveVar } from '@apollo/client/react';
import { useSafeQuery } from 'features/common-ui/api/useSafeQuery';
import {
  GET_IDEA_CORE,
  GET_IDEA_DOCUMENTS,
  UPDATE_IDEA,
  GET_IDEA_KNOWLEDGE_GRAPH,
  GET_IDEA_COLLABORATORS,
  GET_AI_KEY_STATUS,
  RUN_BACKGROUND_TASKS,
} from 'features/core/apollo/queries';
import { useLiveNote } from 'features/collaboration/live/useLiveNote';
import { LivePresence } from 'features/collaboration/live/LivePresence';
import {
  sidebarVar,
  editorStatusVar,
  similarIdeasVar,
  landscapeVar,
  createSimilarIdeasEntry,
  getSimilarIdeasEntry,
} from 'features/core/apollo/localState';
import { client } from 'features/core/apollo/client';
import { getLandscapeEntry, refreshLandscape } from 'features/ideas/utils/landscape';

// Contexts
import { useMessage } from "features/notifications/context/MessageContext";

// Display components
// Import views directly, not through the './display' barrel: the barrel also
// re-exports the canvas view, which would pull the integrations catalogue
// back into this chunk.
import { MarkdownDisplay } from './display/MarkdownDisplay';
import { ProvisionalPatentDisplay } from './display/ProvisionalPatentDisplay';
import { CostStructureDisplay, extractCostStructure } from './display/CostStructureDisplay';
import type { DocumentGenerationState } from './display/DocumentGenerationNotice';
import DocumentEmptyState, { type AiKeyState } from './display/DocumentEmptyState';
import { bridgeKnown } from 'features/voice/bridgeKnown';
import { subscribeToIdeaPublished } from '../events/ideaPublishEvents';

// Utils
import { logError, createLogger } from 'features/core/logError';
import { syncIdeaTitleInCache } from '../utils/syncIdeaTitleCache';
import { WikiLinksProvider } from '../knowledge/WikiLinkContext';
import { makeResolver } from '../knowledge/wikiLinks';
import { InterviewQuote, sourceTargets } from '../knowledge/sources';
import { hasMod } from '../utils/noteFocus';
import { isVaultMode } from 'features/vault/mode';
import { usePageTitle } from 'features/common-ui/hooks/usePageTitle';
import { htmlToPlainText } from 'features/pitch-reels/htmlToPlainText';

const logger = createLogger('IdeaComponent');
const IDEA_TITLE_FALLBACK = 'Untitled idea';

/** The title shares the column of the view below it, so their first letters line up (ADR 0010). */
const titleColumnFor = (aspect: string | undefined) => {
  if (aspect === 'pitch-deck') return 'deck';
  if (aspect === 'business-model-canvas' || aspect === 'cost-structure' || aspect === 'knowledge-graph') return 'wide';
  return 'reading';
};

// For dynamic aspect access, use a type-safe mapping
const aspectMap: Record<string, keyof IdeaType> = {
  "description": "description",
  "business-model-canvas": "businessModelCanvas",
  "cost-structure": "provisionalPatent", // cost structure is extracted from patent
  "pitch-deck": "pitchDeck",
  "product-requirements-document": "productRequirementsDocument",
  "patent": "provisionalPatent",
  "development": "description", // fallback
};

const aspectLabelMap: Record<string, string> = {
  "description": "Note",
  "business-model-canvas": "Canvas",
  "cost-structure": "Costs",
  "pitch-deck": "Deck",
  "product-requirements-document": "Requirements",
  "patent": "Patent",
  "development": "Note",
};

// Utility functions
const logIdea = (message: string, data?: any, ideaId?: string) => {
  logger.log(`[Idea] ${message}`, data);
};

// Helper function to check if HTML content has meaningful text (matches backend logic)
const hasMeaningfulHtml = (html: string): boolean => {
  if (!html || typeof html !== "string") {
    return false;
  }
  const textOnly = html.replace(/<[^>]+>/g, "");
  const normalized = textOnly.replace(/&nbsp;|&#160;/g, " ").trim();
  const cleaned = normalized.replace(/[\u200B-\u200D\uFEFF]/g, "");
  return cleaned !== "";
};

// Define the IdeaType locally
interface IdeaType {
  ideaId: string;
  title: string;
  description?: string;
  pitchDeck?: string;
  productRequirementsDocument?: string;
  provisionalPatent?: string;
  businessModelCanvas?: string;
  similarIdeas?: string;
  createdAt?: string;
}

type GeneratedDocumentKey =
  | 'business-model-canvas'
  | 'pitch-deck'
  | 'product-requirements-document'
  | 'patent';

interface DocumentGenerationSession {
  baselines: Record<GeneratedDocumentKey, string | null>;
  expiresAt: number;
  startedAt: number;
}

const DOCUMENT_GENERATION_TIMEOUT_MS = 6 * 60 * 1000;
const GENERATED_DOCUMENT_KEYS: GeneratedDocumentKey[] = [
  'business-model-canvas',
  'pitch-deck',
  'product-requirements-document',
  'patent',
];

const documentSignature = (value?: string | null) => {
  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  // The whole text, hashed: a regenerated document often keeps its opening lines, so a
  // prefix alone could not tell an updated document from the old one.
  let hash = 0;
  for (let i = 0; i < trimmed.length; i += 1) {
    hash = (Math.imul(31, hash) + trimmed.charCodeAt(i)) | 0;
  }
  return `${trimmed.length}:${hash}`;
};

const setActiveSimilarIdeasIdea = (ideaId: string | null) => {
  const previous = similarIdeasVar();

  if (!ideaId) {
    similarIdeasVar({
      ...previous,
      ideaId: null,
      loading: false,
      error: null,
      data: '',
    });
    return;
  }

  const cached = getSimilarIdeasEntry(previous, ideaId);

  similarIdeasVar({
    ...previous,
    ideaId,
    loading: cached?.loading ?? false,
    error: cached?.error ?? null,
    data: cached?.data ?? '',
  });
};

const updateSimilarIdeasEntry = (
  ideaId: string,
  nextEntry: Partial<ReturnType<typeof createSimilarIdeasEntry>>,
) => {
  const previous = similarIdeasVar();
  const currentEntry = getSimilarIdeasEntry(previous, ideaId) || createSimilarIdeasEntry();
  const mergedEntry = createSimilarIdeasEntry({
    ...currentEntry,
    ...nextEntry,
  });

  similarIdeasVar({
    ...previous,
    ideaId,
    loading: mergedEntry.loading,
    error: mergedEntry.error,
    data: mergedEntry.data,
    byIdeaId: {
      ...previous.byIdeaId,
      [ideaId]: mergedEntry,
    },
  });
};

/** How many words must differ before typing refreshes the similar-ideas landscape again. */
const LANDSCAPE_MIN_CHANGED_WORDS = 8;

// Idea component integrates TipTap editor for editing and auto-saving idea content with debounce.
interface IdeaProps {
  panelActions?: React.ReactNode;
}

export const Idea: React.FC<IdeaProps> = ({ panelActions }) => {
  logIdea('rendered');
  // -------------------- Context and State Hooks --------------------
  const { currentIdeaId } = useReactiveVar(sidebarVar);
  const status = useReactiveVar(editorStatusVar);
  const { setMessage } = useMessage();
  const { ideaAspect = "description", idea_id: routeIdeaId } = useParams();

  // -------------------- Save Idea Mutation Hook --------------------
  const [patchIdea] = useMutation(UPDATE_IDEA);
  const [runBackgroundTasks] = useMutation(RUN_BACKGROUND_TASKS);

  // -------------------- Live notes (ADR 0008) --------------------
  // When the idea is shared, everyone in the Note edits one live document and sees
  // each other's cursors and photos. Solo notes keep the plain editor (no socket).
  const { data: collaboratorsData } = useSafeQuery(GET_IDEA_COLLABORATORS, {
    variables: { ideaId: currentIdeaId as string },
    skip: !currentIdeaId,
    fetchPolicy: 'cache-and-network',
    nextFetchPolicy: 'cache-first',
  });
  // Remember the answer per idea so a failed refetch never drops people out of a live note.
  const sharedRef = useRef<Record<string, boolean>>({});
  if (currentIdeaId && collaboratorsData?.ideaCollaborators) {
    sharedRef.current[currentIdeaId] =
      collaboratorsData.ideaCollaborators.filter(
        (c: { ideaId: string; status: string }) => c.ideaId === currentIdeaId && c.status === 'accepted'
      ).length > 1;
  }
  const isSharedIdea = Boolean(currentIdeaId && sharedRef.current[currentIdeaId]);
  const [loadedIdeaId, setLoadedIdeaId] = useState<string | null>(null);
  const liveRef = useRef(false);

  // -------------------- Refs --------------------
  // lastSavedRef holds the last saved content and ideaId
  const lastSavedRef = useRef<{ content: string; ideaId: string | null }>({
    content: "",
    ideaId: null,
  });
  
  // contentRef holds the current editor content
  const contentRef = useRef<string>("");
  const [content, setContent] = useState("");
  const refetchTimeoutsRef = useRef<number[]>([]);
  const currentIdeaIdRef = useRef<string | null>(currentIdeaId);
  const [documentGenerationSessions, setDocumentGenerationSessions] = useState<Record<string, DocumentGenerationSession>>({});
  const currentDocumentSession = currentIdeaId ? documentGenerationSessions[currentIdeaId] : undefined;
  const shouldLoadDocumentPayload = Boolean(
    currentIdeaId &&
      (ideaAspect === 'business-model-canvas' ||
        ideaAspect === 'cost-structure' ||
        ideaAspect === 'pitch-deck' ||
        ideaAspect === 'product-requirements-document' ||
        ideaAspect === 'patent' ||
        currentDocumentSession)
  );

  // Bring-your-own-key: without a key nothing is drafted, so the document tabs ask for one
  // (and never show a "Generating…" notice that cannot finish).
  const { data: aiKeyData } = useQuery(GET_AI_KEY_STATUS, {
    skip: !shouldLoadDocumentPayload,
    fetchPolicy: 'cache-and-network',
    errorPolicy: 'ignore',
  });
  const openAiKey: AiKeyState = aiKeyData?.aiKeyStatus
    ? aiKeyData.aiKeyStatus.configured
      ? 'ready'
      : 'missing'
    : 'unknown';
  // No key, but Claude Code or Codex answers through `manifest bridge` on this computer: the
  // same Generate button drafts with it (ADR 0005, 0023). Only probed where the bridge is known.
  const [localAgent, setLocalAgent] = useState<string | null>(null);
  useEffect(() => {
    if (openAiKey !== 'missing' || !bridgeKnown()) return undefined;
    let live = true;
    void import('features/voice/localAgent')
      .then(({ probeKnownBridge }) => probeKnownBridge(3000))
      .then((bridge) => {
        if (live) setLocalAgent(bridge?.ready ? bridge.agent : null);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [openAiKey]);
  const aiKey: AiKeyState = openAiKey === 'missing' && localAgent ? 'ready' : openAiKey;

  // Add a flag to track when we're switching ideas
  const isSwitchingRef = useRef(false);

  const clearScheduledRefetches = () => {
    refetchTimeoutsRef.current.forEach((timeoutId) => window.clearTimeout(timeoutId));
    refetchTimeoutsRef.current = [];
  };

  const scheduleDocumentRefetches = () => {
    clearScheduledRefetches();

    // Full document generation can take several minutes depending on model latency, so keep
    // checking for the whole generation window (DOCUMENT_GENERATION_TIMEOUT_MS).
    [5000, 15000, 30000, 60000, 120000, 180000, 270000, 360000].forEach((delay) => {
      const timeoutId = window.setTimeout(() => {
        const activeIdeaId = currentIdeaIdRef.current;
        if (activeIdeaId) {
          logIdea(`Refetch after document generation (${delay / 1000}s)`);
          void client.query({
            query: GET_IDEA_DOCUMENTS,
            variables: { ideaId: activeIdeaId },
            fetchPolicy: "network-only",
          });
        }
      }, delay);

      refetchTimeoutsRef.current.push(timeoutId);
    });
  };

  // Fetch the current idea's data from the backend using the useGetIdeaByIdQuery hook
  const { data: ideaCoreData, loading: isFetching, refetch } = useSafeQuery(GET_IDEA_CORE, {
    variables: { ideaId: currentIdeaId },
    skip: !currentIdeaId, // Skip the query if no currentIdeaId is provided
    fetchPolicy: 'cache-first',
    nextFetchPolicy: 'cache-first',
  });
  const { data: ideaDocumentsData, loading: documentsLoading } = useSafeQuery(GET_IDEA_DOCUMENTS, {
    variables: { ideaId: currentIdeaId },
    skip: !shouldLoadDocumentPayload,
    fetchPolicy: 'cache-first',
    nextFetchPolicy: 'cache-first',
  });
  const ideaData = useMemo(
    () =>
      ideaCoreData?.idea
        ? {
            idea: {
              ...ideaCoreData.idea,
              ...(ideaDocumentsData?.idea || {}),
            },
          }
        : ideaCoreData,
    [ideaCoreData, ideaDocumentsData]
  );
  usePageTitle(htmlToPlainText(ideaData?.idea?.title) || 'Untitled idea');
  const refetchRef = useRef(refetch);
  const ideaSnapshotRef = useRef<IdeaType | null>(null);

  // -------------------- Knowledge graph (ADR 0006, ADR 0010) --------------------
  // Documents cite the idea note with [[wiki-links]]; the graph is built live on the server
  // from the note, interview answers and documents, so refetch it when a document changes.
  // It stays in the background: people see their sources highlighted in the note itself,
  // and agents, the CLI and the vault read the full graph.
  const [searchParams, setSearchParams] = useSearchParams();
  const needsKnowledgeGraph = Boolean(
    currentIdeaId &&
      (shouldLoadDocumentPayload || searchParams.get('cite') || searchParams.get('mark'))
  );
  const {
    data: knowledgeData,
    refetch: refetchKnowledge,
  } = useSafeQuery(GET_IDEA_KNOWLEDGE_GRAPH, {
    variables: { ideaId: currentIdeaId as string },
    skip: !needsKnowledgeGraph,
    fetchPolicy: 'cache-and-network',
    nextFetchPolicy: 'cache-first',
  });
  const knowledgeGraph =
    knowledgeData?.ideaKnowledgeGraph?.ideaId === currentIdeaId
      ? knowledgeData?.ideaKnowledgeGraph
      : null;
  const wikiLinks = useMemo(
    () => ({ graph: knowledgeGraph, resolve: makeResolver(knowledgeGraph) }),
    [knowledgeGraph]
  );
  // The graph (concepts, the semantic model, [[wiki-links]]) is built from the note and the
  // documents, so refetch it when any of them changes, not only when a length does.
  const documentsKey = [
    ideaData?.idea?.description,
    ideaData?.idea?.businessModelCanvas,
    ideaData?.idea?.pitchDeck,
    ideaData?.idea?.productRequirementsDocument,
    ideaData?.idea?.provisionalPatent,
    ideaData?.idea?.similarIdeas,
  ]
    .map((doc) => documentSignature(doc) ?? '-')
    .join('|');
  const documentsKeyRef = useRef(documentsKey);
  useEffect(() => {
    if (documentsKeyRef.current === documentsKey) return;
    documentsKeyRef.current = documentsKey;
    if (needsKnowledgeGraph) void refetchKnowledge?.();
  }, [documentsKey, needsKnowledgeGraph, refetchKnowledge]);

  logIdea("Document data:", {
    hasBMC: !!ideaData?.idea?.businessModelCanvas,
    hasPitchDeck: !!ideaData?.idea?.pitchDeck,
    hasPRD: !!ideaData?.idea?.productRequirementsDocument,
    hasPatent: !!ideaData?.idea?.provisionalPatent,
    hasSimilarIdeas: !!ideaData?.idea?.similarIdeas,
  });

  logIdea("currentIdeaId", currentIdeaId);
  logIdea('ideaData', ideaData);

  useEffect(() => {
    warmTextArea();
  }, []);

  useEffect(() => {
    currentIdeaIdRef.current = currentIdeaId;
  }, [currentIdeaId]);

  useEffect(() => {
    setActiveSimilarIdeasIdea(currentIdeaId);
  }, [currentIdeaId]);

  useEffect(() => {
    refetchRef.current = refetch;
  }, [refetch]);

  useEffect(() => {
    ideaSnapshotRef.current = ideaData?.idea || null;
  }, [ideaData]);

  useEffect(() => {
    if (!currentIdeaId || ideaData?.idea?.ideaId !== currentIdeaId) {
      return;
    }

    const backendSimilarIdeas = ideaData?.idea?.similarIdeas || '';

    // Opening an idea shows its landscape right away, not only after the next keystroke.
    const loadedIdeaId = currentIdeaId;
    const noteText = ideaData?.idea?.description || '';
    if (!getLandscapeEntry(landscapeVar(), loadedIdeaId).data) {
      void refreshLandscape(client, loadedIdeaId, {
        text: noteText,
        title: ideaData?.idea?.title || '',
      });
    }

    if (backendSimilarIdeas) {
      const currentEntry = getSimilarIdeasEntry(similarIdeasVar(), currentIdeaId);
      if (
        !currentEntry ||
        currentEntry.data !== backendSimilarIdeas ||
        currentEntry.loading ||
        currentEntry.error
      ) {
        updateSimilarIdeasEntry(currentIdeaId, {
          loading: false,
          error: null,
          data: backendSimilarIdeas,
          updatedAt: Date.now(),
        });
      }
    }
  }, [currentIdeaId, ideaData?.idea?.ideaId, ideaData?.idea?.similarIdeas]);

  const startDocumentGenerationTracking = (ideaId: string) => {
    const snapshot = ideaSnapshotRef.current;

    setDocumentGenerationSessions((previous) => ({
      ...previous,
      [ideaId]: {
        startedAt: Date.now(),
        expiresAt: Date.now() + DOCUMENT_GENERATION_TIMEOUT_MS,
        baselines: {
          'business-model-canvas': documentSignature(snapshot?.businessModelCanvas),
          'pitch-deck': documentSignature(snapshot?.pitchDeck),
          'product-requirements-document': documentSignature(snapshot?.productRequirementsDocument),
          patent: documentSignature(snapshot?.provisionalPatent),
        },
      },
    }));
  };

  const getPendingDocuments = (
    session: DocumentGenerationSession | undefined,
    idea: IdeaType | null | undefined
  ): GeneratedDocumentKey[] => {
    if (!session || Date.now() >= session.expiresAt) {
      return [];
    }

    return GENERATED_DOCUMENT_KEYS.filter((documentKey) => {
      const baseline = session.baselines[documentKey];

      const currentSignature =
        documentKey === 'business-model-canvas'
          ? documentSignature(idea?.businessModelCanvas)
          : documentKey === 'pitch-deck'
            ? documentSignature(idea?.pitchDeck)
            : documentKey === 'product-requirements-document'
              ? documentSignature(idea?.productRequirementsDocument)
              : documentSignature(idea?.provisionalPatent);

      return baseline === currentSignature;
    });
  };

  const pendingGeneratedDocuments = getPendingDocuments(
    currentDocumentSession,
    (ideaData?.idea as IdeaType | undefined) || null
  );

  const getDocumentGenerationState = (documentKey: GeneratedDocumentKey): DocumentGenerationState | null => {
    if (aiKey === 'missing' || !currentDocumentSession || !pendingGeneratedDocuments.includes(documentKey)) {
      return null;
    }

    return {
      startedAt: currentDocumentSession.startedAt,
      pendingDocuments: pendingGeneratedDocuments,
      mode: currentDocumentSession.baselines[documentKey] ? 'refresh' : 'initial',
    };
  };

  // "Generate" on an empty document (e.g. right after adding a key): draft every document
  // from the saved note, the same run a note edit starts.
  const noteForGeneration = ideaData?.idea?.description || contentRef.current;
  const draftWithLocalAgent = async (ideaId: string, documentTitle: string) => {
    const ideaTitle = htmlToPlainText(ideaData?.idea?.title) || 'Untitled idea';
    setMessage(`${localAgent} is drafting the ${documentTitle}…`, 'info');
    try {
      const { runBridgeTurn } = await import('features/voice/localAgent');
      let failed: string | null = null;
      await runBridgeTurn(
        `Draft the ${documentTitle} for my idea "${ideaTitle}" (Manifest idea ${ideaId}) from its note, and save it to this idea in Manifest. Reply in one short sentence once it's saved.`,
        { path: window.location.pathname, ideaId, ideaTitle },
        (event) => {
          if (event.kind === 'error') failed = event.text;
        },
      );
      if (failed) throw new Error(failed);
      scheduleDocumentRefetches();
      setMessage(`The ${documentTitle} is drafted.`, 'success');
    } catch (error) {
      logError('Local agent draft failed', error, { ideaId });
      setMessage(`${localAgent} couldn't finish the ${documentTitle}. Try again, or run: manifest bridge --doctor`, 'error');
    }
  };
  const generateDocuments =
    currentIdeaId && hasMeaningfulHtml(noteForGeneration || '')
      ? async () => {
          try {
            await runBackgroundTasks({
              variables: { ideaId: currentIdeaId, description: noteForGeneration as string },
            });
            startDocumentGenerationTracking(currentIdeaId);
            scheduleDocumentRefetches();
          } catch (error) {
            logError('Failed to start document generation', error, { ideaId: currentIdeaId });
            setMessage("Couldn't start drafting. Try again.", 'error');
          }
        }
      : undefined;
  const emptyStateFor = (title: string, fallbackMessage: string) => (
    <DocumentEmptyState
      title={title}
      fallbackMessage={fallbackMessage}
      aiKey={aiKey}
      onGenerate={
        openAiKey === 'missing' && localAgent && currentIdeaId && generateDocuments
          ? () => void draftWithLocalAgent(currentIdeaId, title)
          : generateDocuments
      }
    />
  );

  const startDocumentGenerationTrackingRef = useRef(startDocumentGenerationTracking);
  const scheduleDocumentRefetchesRef = useRef(scheduleDocumentRefetches);
  startDocumentGenerationTrackingRef.current = startDocumentGenerationTracking;
  scheduleDocumentRefetchesRef.current = scheduleDocumentRefetches;

  useEffect(() => {
    return subscribeToIdeaPublished((publishedIdeaId) => {
      if (publishedIdeaId === currentIdeaIdRef.current) {
        startDocumentGenerationTrackingRef.current(publishedIdeaId);
        scheduleDocumentRefetchesRef.current();
      }
    });
  }, []);

  // -------------------- Editor Setup --------------------
  // debouncedSave is a debounced function that saves the editor content to the backend
  const debouncedSave = useRef(
    debounce(async (content: string, ideaId: string | null) => {
      logIdea('debouncedSave called', { content, ideaId });
      
      // Don't save if we're in the middle of switching ideas
      if (isSwitchingRef.current) {
        logIdea('Skipping save - switching ideas');
        return;
      }
      
      if (!ideaId) {
        logger.warn("[Idea] Skipping patchIdea — no ideaId provided.");
        setMessage("Open an idea before you write.", "info");
        return;
      }

      // Don't save if description has no meaningful content (matches backend validation)
      if (!hasMeaningfulHtml(content)) {
        logIdea('Skipping description save - no meaningful HTML content');
        return;
      }

      editorStatusVar('saving');
      try {
        const response = await patchIdea({
          variables: {
            ideaId,
            description: content,
          },
          // Live sessions already share this edit; the header stops the server
          // from announcing it to the room a second time.
          context: liveRef.current ? { headers: { 'X-Manifest-Live-Note': '1' } } : undefined,
        });
        logIdea("Patch response from backend:", response);

        // The version list is now out of date. Dropping it from the cache makes an open
        // versions panel fetch it again, and a closed one fetch it when opened; nothing is
        // fetched after every save while nobody is looking at versions.
        if (client.cache.evict({ id: 'ROOT_QUERY', fieldName: 'ideaVersions', args: { ideaId } })) client.cache.gc();

        // ✅ Remember the last successfully saved version so we can
        // detect unsaved local edits later and avoid overwriting them
        lastSavedRef.current = { content, ideaId };
        startDocumentGenerationTracking(ideaId);
        scheduleDocumentRefetches();
      } catch (error) {
        logError("Failed to patch idea content", error, { content: contentRef.current, ideaId: currentIdeaId });
        setMessage("Couldn't save your changes. Try again.", "error");
      }
      editorStatusVar('idle');
    }, 1200)
  ).current;

  // The words the similar-ideas landscape was last refreshed for.
  const landscapeWordsRef = useRef<{ ideaId: string; words: Set<string> } | null>(null);
  // Debounced background task updater
  const debouncedBackgroundTasks = useRef(
    debounce(async (content: string) => {
      logIdea('debouncedBackgroundTasks called', { content });
      const activeIdeaId = currentIdeaIdRef.current;
      if (!content || !activeIdeaId) return;
      
      // Extract plain text from HTML for better AI processing
      const plainText = content.replace(/<[^>]*>/g, '').trim();
      if (!plainText || plainText.length < 10) {
        logIdea('Skipping background tasks - content too short');
        return;
      }
      
      // Similar ideas only change when the idea does: a few edited words don't warrant another
      // search (and AI summary on the founder's key) every time typing pauses.
      const words = new Set(plainText.toLowerCase().split(/\W+/).filter(Boolean));
      const previous = landscapeWordsRef.current;
      if (previous && previous.ideaId === activeIdeaId) {
        let changed = 0;
        words.forEach((word) => { if (!previous.words.has(word)) changed += 1; });
        previous.words.forEach((word) => { if (!words.has(word)) changed += 1; });
        if (changed < LANDSCAPE_MIN_CHANGED_WORDS) {
          logIdea('Skipping landscape refresh - small change', { changed });
          return;
        }
      }
      landscapeWordsRef.current = { ideaId: activeIdeaId, words };
      logIdea('Refreshing related idea insights', { ideaId: activeIdeaId, contentLength: plainText.length });

      // Similar ideas and their summary (written by AI when the founder has a key).
      await refreshLandscape(client, activeIdeaId, { text: content });
    }, 2000) // Increased debounce to 2 seconds to avoid too many calls
  ).current;

  // Log similar ideas from Redux
  const { data: similarIdeas } = useReactiveVar(similarIdeasVar);
  logIdea('similarIdeas from Redux', { similarIdeas });

  // Reset the global editor status when the user navigates between ideas or
  // aspects so a stale "typing"/"saving" doesn't survive across the context
  // (regression #16). The Note view starts at `idle` — that's the truthful
  // baseline for a freshly mounted aspect.
  useEffect(() => {
    editorStatusVar('idle');
  }, [currentIdeaId, ideaAspect]);

  useEffect(() => {
    if (!currentIdeaId || !currentDocumentSession) {
      return;
    }

    if (pendingGeneratedDocuments.length > 0) {
      return;
    }

    setDocumentGenerationSessions((previous) => {
      if (!previous[currentIdeaId]) {
        return previous;
      }

      const nextSessions = { ...previous };
      delete nextSessions[currentIdeaId];
      return nextSessions;
    });
  }, [currentDocumentSession, currentIdeaId, pendingGeneratedDocuments.length]);

  // Add local state for the title
  const [title, setTitle] = useState("");
  const titleInputRef = useRef<HTMLInputElement>(null);
  // Track whether the user is actively editing the title so we don't overwrite
  // the input value from a background update or need to imperatively blur.
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  // Track the title that we're currently saving to prevent overwriting it
  const pendingTitleSaveRef = useRef<string | null>(null);
  const isSavingTitleRef = useRef(false);
  // Distinguish "data not loaded yet" from "data loaded but title is empty".
  // While the query is still pending we leave the local title state empty so
  // the input stays empty instead of flashing the fallback title over an existing
  // idea (regression #14); the editor shows a skeleton until then.
  const ideaRowLoaded = Boolean(ideaData?.idea);
  const backendTitle: string | null = ideaRowLoaded
    ? (ideaData?.idea?.title?.trim() ? ideaData!.idea!.title! : IDEA_TITLE_FALLBACK)
    : null;

  // Sync local title state with backend value only when idea ID changes or backend title changes,
  // but do NOT overwrite if the user is actively editing (input is focused) or if we're saving a title
  useEffect(() => {
    logIdea('useEffect: sync local title state', {
      currentIdeaId,
      backendTitle,
      isEditingTitle,
      isSavingTitle: isSavingTitleRef.current,
      pendingTitleSave: pendingTitleSaveRef.current,
      currentTitle: title
    });

    // Don't sync until the backend row is actually loaded (regression #14).
    if (backendTitle === null) {
      return;
    }

    // Don't overwrite if user is editing or if we have a save in progress
    if (isEditingTitle || isSavingTitleRef.current) {
      logIdea('Skipping title sync - user editing or save in progress');
      return;
    }

    // Don't overwrite if the current title matches what we're trying to save
    if (pendingTitleSaveRef.current !== null && title === pendingTitleSaveRef.current) {
      logIdea('Skipping title sync - title matches pending save');
      return;
    }

    // Only update the local title if it differs from the backend
    if (title !== backendTitle) {
      logIdea('Updating title from backend', { from: title, to: backendTitle });
      setTitle(backendTitle);
      // Clear pending save ref since we've synced with backend
      pendingTitleSaveRef.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentIdeaId, ideaData?.idea?.title, isEditingTitle]);

  // 📌 Imperative blur no longer required – handled via isEditingTitle flag.

  // -------------------- Throttled Title Save Logic --------------------
  const throttledTitleSave = useRef(
    throttle(async (title: string, ideaId: string | null) => {
      logIdea('throttledTitleSave called', { title, ideaId });
      if (!ideaId || typeof ideaId !== "string") {
        logger.warn("[Idea] Invalid ideaId for title patchIdea:", ideaId);
        setMessage("Couldn't save the title. Reload the idea and try again.", "error");
        return;
      }

      // Don't save if title is empty or just whitespace
      if (!title || typeof title !== "string" || title.trim() === "") {
        logIdea('Skipping title save - title is empty or whitespace');
        return;
      }

      // Persist the trimmed value so we don't store leading/trailing whitespace
      // (regression #28). Surrounding spaces in DB cause aria-label / sidebar
      // diff churn and look like sloppy data to investors.
      const normalizedTitle = title.trim();

      // Track that we're saving this title
      isSavingTitleRef.current = true;
      pendingTitleSaveRef.current = normalizedTitle;

      logIdea("Triggering throttled title patchIdea:", { title: normalizedTitle, ideaId });
      editorStatusVar('saving');

      try {
        const response = await patchIdea({
          variables: {
            ideaId: ideaId,
            title: normalizedTitle,
          }
        });

        logIdea("Title patchIdea response:", response);
        syncIdeaTitleInCache(
          client.cache,
          ideaId,
          response?.data?.updateIdea?.title || normalizedTitle
        );
        // Clear the pending save ref after successful save
        pendingTitleSaveRef.current = null;
      } catch (error) {
        logError("Failed to patch idea title", error);
        setMessage("Couldn't save the title. Try again.", "error");
        // Clear pending save ref on error so we can retry
        pendingTitleSaveRef.current = null;
      } finally {
        // Always clear the saving flag
        isSavingTitleRef.current = false;
      }

      editorStatusVar('idle');
    }, 2000)
  ).current;

  // "Leave site?" only while an edit is still waiting to be saved (a pending autosave or
  // title save); a saved or untouched note leaves quietly.
  useWarnBeforeUnload(
    () =>
      isSavingTitleRef.current ||
      (contentRef.current !== lastSavedRef.current.content && hasMeaningfulHtml(contentRef.current))
  );

  // ⌘S / Ctrl+S: save now instead of waiting for the autosave pause (and never open the
  // browser's "Save page" dialog).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!hasMod(event) || event.shiftKey || event.altKey || event.key.toLowerCase() !== 's') return;
      event.preventDefault();
      debouncedSave.flush();
      throttledTitleSave.flush();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [debouncedSave, throttledTitleSave]);

  // -------------------- Effect: Cleanup debounced saveIdeas on unmount --------------------
  useEffect(() => {
    logIdea('useEffect: cleanup debounced saveIdeas on unmount');
    return () => {
      logger.log("[Idea] Cleaning up debounced saveIdea on unmount");
      debouncedSave.cancel();
      throttledTitleSave.cancel();
      debouncedBackgroundTasks.cancel();
      clearScheduledRefetches();
    };
  }, [debouncedSave, throttledTitleSave, debouncedBackgroundTasks]);

  const prevIdeaIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (prevIdeaIdRef.current && prevIdeaIdRef.current !== currentIdeaId) {
      // Set the switching flag to prevent saves
      isSwitchingRef.current = true;
      
      // 1️⃣ Persist any queued debounced save for the previous idea **now**
      debouncedSave.flush();
      throttledTitleSave.flush?.(); // lodash/throttle provides flush
    }

    // 2️⃣ Cancel timers so they don't run against the new ideaId/context
    debouncedSave.cancel();
    throttledTitleSave.cancel();
    debouncedBackgroundTasks.cancel();
    clearScheduledRefetches();

    // 3️⃣ Reset local editor state for the new idea
    // NOTE: Don't update lastSavedRef.current.ideaId here - let the content loading
    // useEffect detect the switch and update it when content is successfully loaded
    contentRef.current = '';
    lastSavedRef.current = { content: '', ideaId: lastSavedRef.current.ideaId };
    setContent('');

    prevIdeaIdRef.current = currentIdeaId;
    
    // Clear the switching flag after a short delay to allow the new content to load
    setTimeout(() => {
      isSwitchingRef.current = false;
    }, 100);
  }, [currentIdeaId, debouncedSave, throttledTitleSave]);

  // Hydrate after the idea-switch reset above, including synchronous cache hits.
  // Resetting after this effect would erase cached notes until another response.
  useEffect(() => {
    // Whenever this idea's data is here, decide whether to update the editor: also while a
    // refresh is still in flight, so a note saved on this device (persistedCache.ts) shows at
    // once; the editor stays read-only until the server's copy arrives (editable={!isFetching}).
    if (ideaData?.idea) {
      const ideaObj = (ideaData as any).idea;

      // Ensure the loaded data matches the current idea
      if (ideaObj.ideaId !== currentIdeaId) {
        logIdea('Skipping content load - ideaId mismatch', {
          loadedIdeaId: ideaObj.ideaId,
          currentIdeaId
        });
        return;
      }

      const mappedAspect = aspectMap[ideaAspect] || "description";
      const newContent = ideaObj[mappedAspect] ?? "";

      /**
       * If we've switched ideas (ideaId changed), always load the new content.
       * Otherwise, only overwrite local editor state when *both*:
       *   1. The remote content differs from what is currently shown, *and*
       *   2. We have no unsaved local edits (editor content matches the last
       *      version that was persisted).
       *
       * This prevents "rollback" where a slow network response delivers an
       * older version and clobbers freshly-typed characters.
       */
      const hasSwitchedIdeas = lastSavedRef.current.ideaId !== currentIdeaId;
      const noUnsavedChanges = contentRef.current === lastSavedRef.current.content;
      const contentDiffers = contentRef.current !== newContent;

      // Always load content when switching ideas, or when we have no unsaved changes and content differs
      if (hasSwitchedIdeas) {
        logIdea('Loading content into editor - switched ideas', {
          previousIdeaId: lastSavedRef.current.ideaId,
          currentIdeaId,
          newContentLength: newContent.length
        });
        setContent(newContent);
        contentRef.current = newContent;
        // Update lastSavedRef to reflect what's actually saved in the backend
        lastSavedRef.current = { content: newContent, ideaId: currentIdeaId };
      } else if (noUnsavedChanges && contentDiffers) {
        logIdea('Loading content into editor - content changed', {
          noUnsavedChanges,
          contentDiffers,
          newContentLength: newContent.length
        });
        setContent(newContent);
        contentRef.current = newContent;
        // Update lastSavedRef to reflect what's actually saved in the backend
        lastSavedRef.current = { content: newContent, ideaId: currentIdeaId };
      } else {
        logIdea('Skipping content load', {
          hasSwitchedIdeas,
          noUnsavedChanges,
          contentDiffers,
          currentContentLength: contentRef.current.length,
          newContentLength: newContent.length
        });
      }
    }
  }, [ideaData, isFetching, ideaAspect, currentIdeaId]);


  // Handle title input change
  const handleTitleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextTitle = e.target.value;
    logIdea('title onChange', nextTitle);
    setTitle(nextTitle);
    syncIdeaTitleInCache(client.cache, currentIdeaId, nextTitle);
    throttledTitleSave(nextTitle, currentIdeaId);
  };

  const handleTitleFocus = () => {
    setIsEditingTitle(true);
    // Clear pending save ref when user starts editing again
    pendingTitleSaveRef.current = null;
  };

  const handleTitleBlur = () => {
    setIsEditingTitle(false);
    // Flush any pending save so that blur behaves like "commit"
    throttledTitleSave.flush?.();
  };

  const handleTitleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      titleInputRef.current?.blur();
      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      throttledTitleSave.cancel();
      pendingTitleSaveRef.current = null;
      if (backendTitle !== null) {
        setTitle(backendTitle);
        syncIdeaTitleInCache(client.cache, currentIdeaId, backendTitle);
      }
      setIsEditingTitle(false);
      titleInputRef.current?.blur();
    }
  };

  // Handle editor content change
  const handleEditorContentChange = (newContent: string) => {
    // The editor owns what is typed; `content` only changes when a note is loaded into it, so a
    // keystroke no longer re-renders this whole view (TextArea applies only new values).
    contentRef.current = newContent;
    // Writing means the reader is done looking at the source: drop the highlight.
    if (searchParams.has('cite') || searchParams.has('mark')) {
      const next = new URLSearchParams(searchParams);
      next.delete('cite');
      next.delete('mark');
      setSearchParams(next, { replace: true });
    }

    const hasChanged = newContent !== lastSavedRef.current.content;
    if (hasChanged) {
      editorStatusVar('typing');
      debouncedSave(newContent, currentIdeaId);
      debouncedBackgroundTasks(newContent);
    }
  };

  useEffect(() => {
    if (!isFetching && currentIdeaId && ideaData?.idea?.ideaId === currentIdeaId) {
      setLoadedIdeaId(currentIdeaId);
    }
  }, [isFetching, currentIdeaId, ideaData?.idea?.ideaId]);
  // Once this idea's note has loaded, stay live through later refetches and errors.
  const liveEnabled = isSharedIdea && ideaAspect === 'description' && loadedIdeaId === currentIdeaId;
  const { session: liveSession, snapshot: liveSnapshot } = useLiveNote(
    currentIdeaId,
    liveEnabled,
    (html) => {
      // The room restarts from the saved note; an agent/CLI edit carries the newest copy.
      if (html) {
        setContent(html);
        contentRef.current = html;
        lastSavedRef.current = { content: html, ideaId: currentIdeaId };
      }
    }
  );
  liveRef.current = Boolean(liveSession);
  // An empty room is filled from the saved note, fetched fresh so a stale cached
  // copy can never overwrite what collaborators saved.
  const loadSavedNote = async () => {
    const result = await client.query({
      query: GET_IDEA_CORE,
      variables: { ideaId: currentIdeaId as string },
      fetchPolicy: 'network-only',
    });
    const fresh = (result.data as { idea?: { description?: string | null } } | undefined)?.idea;
    return fresh?.description || contentRef.current || '';
  };

  // -------------------- Render UI --------------------
  // Until this idea's own row is here (the sidebar id can trail the URL for a render, and a
  // slow phone network takes seconds), show a skeleton rather than an empty title and
  // "Start typing your idea…", which read as a different, blank idea.
  const ideaReady = Boolean(
    currentIdeaId &&
      (!routeIdeaId || routeIdeaId === currentIdeaId) &&
      ideaData?.idea?.ideaId === currentIdeaId
  );
  const awaitingIdea = !ideaReady && (isFetching || !currentIdeaId || Boolean(routeIdeaId && routeIdeaId !== currentIdeaId));
  const awaitingDocuments =
    ideaAspect !== 'description' && shouldLoadDocumentPayload && documentsLoading && !ideaDocumentsData?.idea;
  const currentAspectLabel = aspectLabelMap[ideaAspect] || "Note";
  const showHeaderLabel = currentAspectLabel !== "Note";

  return (
    <div className="manifest-panel manifest-note flex h-full flex-col overflow-hidden">
      <div className="manifest-note-header">
        <div className="manifest-note-toolbar">
          <div className="manifest-note-tools text-xs font-medium text-gray500 dark:text-gray400">
            {panelActions}
            {showHeaderLabel ? <span>{currentAspectLabel}</span> : null}
          </div>

          {currentIdeaId && (
            <div className="manifest-note-tools">
              {liveSession ? <LivePresence snapshot={liveSnapshot} /> : null}
              {/* A vault keeps its own history (ADR 0012); sharing lives in the account. */}
              <VersionButton
                ideaId={currentIdeaId}
                onVersionRestored={() => refetch()}
                getCurrentNote={() => ({
                  title,
                  description:
                    (ideaAspect === 'description' && loadedIdeaId === currentIdeaId
                      ? contentRef.current
                      : ideaData?.idea?.description) || '',
                })}
              />
              {isVaultMode() ? null : <ShareButton ideaId={currentIdeaId} />}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-end justify-between gap-2">
          <div className="group min-w-0 flex-1">
            {awaitingIdea ? (
              <div className="manifest-idea-skeleton manifest-idea-skeleton--title" aria-hidden="true"><i /></div>
            ) : null}
            <label className="sr-only" htmlFor="idea-title-input">Idea title</label>
            <input
              hidden={awaitingIdea}
              aria-describedby="idea-title-helper"
              aria-label="Idea title"
              className="manifest-note-title manifest-note-title--column"
              data-column={titleColumnFor(ideaAspect)}
              id="idea-title-input"
              onBlur={handleTitleBlur}
              onChange={handleTitleInputChange}
              onFocus={handleTitleFocus}
              onKeyDown={handleTitleKeyDown}
              placeholder={IDEA_TITLE_FALLBACK}
              ref={titleInputRef}
              type="text"
              value={title}
            />
            <p
              className="sr-only"
              id="idea-title-helper"
            >
              {isEditingTitle
                ? 'Press Enter to save, or Esc to cancel.'
                : 'Click the title to rename this idea.'}
            </p>
          </div>

        </div>
      </div>
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        {ideaAspect === 'description' && currentIdeaId ? (
          <Suspense fallback={null}>
            <NoteDictationOrb ideaId={currentIdeaId} />
          </Suspense>
        ) : null}
        <WikiLinksProvider value={wikiLinks}>
        <div className="manifest-note-content flex-1 overflow-auto">
          {awaitingIdea || awaitingDocuments ? (
            <div className="manifest-idea-skeleton" role="status" aria-busy="true" data-testid="idea-loading">
              <span className="sr-only">Opening idea…</span>
              <i /><i /><i /><i />
            </div>
          ) : ideaAspect === 'business-model-canvas' ? (
            <Suspense fallback={<div className="min-h-[16rem]" aria-busy="true" />}>
              <BusinessModelCanvasDisplay
                content={ideaData?.idea?.businessModelCanvas}
                fallbackMessage="Start typing your idea to generate the business model canvas automatically."
                emptyState={emptyStateFor("Business model canvas", "Start typing your idea to generate the business model canvas automatically.")}
                generationState={getDocumentGenerationState('business-model-canvas')}
              />
            </Suspense>
          ) : ideaAspect === 'cost-structure' ? (
            (() => {
              const bmcData = ideaData?.idea?.businessModelCanvas;
              const costData = bmcData ? extractCostStructure(bmcData) : null;
              return (
                <CostStructureDisplay
                  cost={costData}
                  generationState={getDocumentGenerationState('business-model-canvas')}
                />
              );
            })()
          ) : ideaAspect === 'pitch-deck' ? (
            <MarkdownDisplay 
              content={ideaData?.idea?.pitchDeck} 
              fallbackMessage="Start typing your idea to generate the Pitch Deck automatically."
                emptyState={emptyStateFor("Pitch deck", "Start typing your idea to generate the Pitch Deck automatically.")}
              generationState={getDocumentGenerationState('pitch-deck')}
              title="Pitch deck"
              variant="pitch-deck"
              documentType="pitch_deck"
              ideaId={currentIdeaId || undefined}
            />
          ) : ideaAspect === 'product-requirements-document' ? (
            <MarkdownDisplay 
              content={ideaData?.idea?.productRequirementsDocument} 
              fallbackMessage="Start typing your idea to generate the Product Requirements Document automatically."
                emptyState={emptyStateFor("Product requirements document", "Start typing your idea to generate the Product Requirements Document automatically.")}
              generationState={getDocumentGenerationState('product-requirements-document')}
              title="Product requirements document"
              variant="prd"
              documentType="product_requirements_document"
            />
          ) : ideaAspect === 'knowledge-graph' ? (
            // The graph view moved out of the app (ADR 0010); keep old links working.
            <Navigate to={`../description${window.location.search}`} relative="path" replace />
          ) : ideaAspect === 'patent' ? (
            <ProvisionalPatentDisplay
              ideaId={currentIdeaId}
              fallbackMessage="Start typing your idea to generate the Provisional Patent Draft automatically."
              generationState={getDocumentGenerationState('patent')}
            />
          ) : (
            <div className="flex flex-col gap-6">
              <InterviewQuote graph={knowledgeGraph} />
<Suspense fallback={<div className="min-h-[16rem]" aria-busy="true" />}>
              <TextArea
                value={content}
                onChange={handleEditorContentChange}
                editable={!isFetching}
                autoFocus={ideaAspect === 'description'}
                focusKey={`${currentIdeaId || 'no-idea'}-${ideaAspect}`}
                // Only once this idea's own text is in the editor, so a position is never
                // restored into (or saved from) the previous note while switching.
                noteKey={
                  currentIdeaId && lastSavedRef.current.ideaId === currentIdeaId
                    ? `note:${currentIdeaId}`
                    : undefined
                }
                className="min-h-[16rem]"
                placeholder="Write your idea…"
                highlights={sourceTargets(knowledgeGraph, searchParams)}
                live={liveSession}
                loadSavedNote={loadSavedNote}
                dictationTarget
              />
              </Suspense>
            </div>
          )}
        </div>
        </WikiLinksProvider>
        {/* Status footer is only meaningful on the editable Note (description)
            view. Read-only generated aspects (BMC, Pitch Deck, PRD, Patent,
            etc.) shouldn't display "Typing…" or "Saving…" since the user
            isn't editing them — this caused regression #16 where the
            indicator persisted across asset tabs. */}
        {ideaAspect === "description" ? (
          <div className="manifest-note-status shrink-0 border-t border-theme-primary px-4 py-2">
            {/* Left-aligned: the voice button floats at the bottom right. */}
            <div
              className="text-left text-xs font-medium text-theme-secondary"
              data-testid="idea-status-footer"
              role="status"
              aria-live="polite"
            >
              {status === "saving" && (
                <span className="flex items-center gap-2">
                  <svg aria-hidden="true" className="animate-spin h-3 w-3" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                  </svg>
                  Saving…
                </span>
              )}
              {status === "typing" && (
                <span>Typing…</span>
              )}
              {status === "idle" && (
                <span className="text-success-600 dark:text-success-400 flex items-center gap-1.5">
                  <svg aria-hidden="true" className="h-3 w-3" fill="currentColor" viewBox="0 0 20 20">
                    <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                  </svg>
                  All changes saved
                </span>
              )}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
};
