import React, {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type IconProps, AlertIcon, ArrowRightIcon, CheckIcon, CloseIcon, DocumentIcon, GlobeIcon, MessageIcon, PlusIcon, SearchIcon, SparklesIcon } from "features/common-ui/icons";
import { useApolloClient, useMutation } from "@apollo/client/react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";

import { useSafeQuery } from "features/common-ui/api/useSafeQuery";
import {
  CREATE_IDEA,
  GET_IDEAS,
  IDEA_LANDSCAPE,
  UNIVERSAL_SEARCH,
} from "features/core/apollo/queries";
import { mixResults } from "features/ideas/utils/landscape";
import { sidebarVar } from "features/core/apollo/localState";
import type { LandscapeItem } from "features/core/apollo/operationTypes";
import { useMessage } from "features/notifications/context/MessageContext";
import { safeNavigate } from "utils/safeNavigate";
import { subscribeToVoiceSearchCommand } from "features/voice/voiceCommandEvents";
import {
  askManifest,
  AskNeedsKeyError,
  AskUnavailableError,
  type AskEvent,
  type AskSource,
} from "features/voice/askManifest";
import type { LiveActivity } from "features/voice/liveVoice";
import {
  contextFromPath,
  withIdeaTitle,
} from "features/voice/usePipecatVoiceSession";

import AiKeyNeeded from "features/ai/AiKeyNeeded";
import { hasMod, isApple } from "features/ideas/utils/noteFocus";
import AnswerText from "./AnswerText";
import "./universalSearch.css";

/*
 * ⌘K is one place to find things and to ask Manifest. Typing searches your ideas at once;
 * the first row asks Manifest, the same agent (prompt, tools, key) that answers in voice.
 * Asking turns the panel into a conversation; Backspace on an empty field goes back to search.
 */

interface IdeaListItem {
  ideaId: string;
  title: string;
  description?: string | null;
  isPublished?: boolean;
}

interface SearchIdeaResult {
  ideaId: string;
  title: string;
  snippet: string;
  matchedIn?: string | null;
  createdAt: string;
  userId: string;
  isPublished: boolean;
  creatorName?: string | null;
  creatorAvatar?: string | null;
}

interface SearchMessageResult {
  conversationId: string;
  kind: string;
  title: string;
  preview?: string | null;
  lastMessageAt: string;
  unreadCount: number;
  ideaTitle?: string | null;
}

interface UniversalSearchPayload {
  query: string;
  myIdeas: SearchIdeaResult[];
  publishedIdeas: SearchIdeaResult[];
  messages?: SearchMessageResult[];
}

interface UniversalSearchResponse {
  universalSearch: UniversalSearchPayload;
}

interface IdeasResponse {
  ideas: IdeaListItem[];
}

type RowIcon = "ask" | "plus" | "idea" | "published" | "message" | "arrow";

interface PaletteItem {
  id: string;
  section: string;
  icon: RowIcon;
  title: string;
  subtitle?: string;
  highlight?: string;
  onSelect: () => void | Promise<void>;
}

interface SearchState {
  results: UniversalSearchPayload | null;
  loading: boolean;
  error: string | null;
}

export interface AskTurn {
  id: number;
  question: string;
  answer: string;
  activities: LiveActivity[];
  status: "thinking" | "answering" | "done" | "error";
  error?: string;
  /** No OpenAI key (and no local agent): show the "add your key" card, not an error. */
  needsKey?: boolean;
}

const WEB_RESULT_LIMIT = 6;
const RESULT_LIMIT = 4;
const EMPTY_SEARCH: SearchState = {
  results: null,
  loading: false,
  error: null,
};

const stripMarkup = (value?: string | null) =>
  (value || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();

// A subtitle that only repeats the title adds noise; drop it.
const distinctSubtitle = (title: string, value?: string | null) => {
  const text = stripMarkup(value);
  return text && text.toLowerCase() !== title.trim().toLowerCase()
    ? text
    : undefined;
};

const isEditableTarget = (target: EventTarget | null) => {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  if (target.isContentEditable) {
    return true;
  }
  const tagName = target.tagName.toLowerCase();
  return tagName === "input" || tagName === "textarea" || tagName === "select";
};

const buildIdeaTitle = (value: string, fallback = "Untitled idea") => {
  const normalized = value.replace(/\s+/g, " ").trim();
  return normalized ? normalized.slice(0, 80) : fallback;
};

const buildSeedDescription = (
  query: string,
  results: UniversalSearchPayload | null,
  selectedPublishedIdea?: SearchIdeaResult,
) => {
  const lines: string[] = [`Idea seed: ${buildIdeaTitle(query)}`];

  if (selectedPublishedIdea) {
    const creator = selectedPublishedIdea.creatorName
      ? ` by ${selectedPublishedIdea.creatorName}`
      : "";
    lines.push(
      `Published inspiration:\n${selectedPublishedIdea.title}${creator}\n${selectedPublishedIdea.snippet}`,
    );
  }
  if (results?.myIdeas?.length) {
    lines.push(
      `Relevant internal notes:\n${results.myIdeas
        .slice(0, 3)
        .map((idea) => `- ${idea.title}: ${idea.snippet}`)
        .join("\n")}`,
    );
  }
  return lines.join("\n\n").trim();
};

/** The part of `text` that matches the query, bold, as Apple's search does. */
const Highlighted: React.FC<{ text: string; query?: string }> = ({
  text,
  query,
}) => {
  const needle = (query || "").trim();
  const at = needle ? text.toLowerCase().indexOf(needle.toLowerCase()) : -1;
  if (at < 0) {
    return <>{text}</>;
  }
  return (
    <>
      {text.slice(0, at)}
      <mark>{text.slice(at, at + needle.length)}</mark>
      {text.slice(at + needle.length)}
    </>
  );
};

const GLYPHS: Record<RowIcon | "search" | "clear" | "check" | "warn", React.FC<IconProps>> = {
  search: SearchIcon,
  ask: SparklesIcon,
  plus: PlusIcon,
  idea: DocumentIcon,
  published: GlobeIcon,
  message: MessageIcon,
  arrow: ArrowRightIcon,
  clear: CloseIcon,
  check: CheckIcon,
  warn: AlertIcon,
};

const Glyph: React.FC<IconProps & { name: keyof typeof GLYPHS }> = ({ name, size = "sm", ...props }) =>
  React.createElement(GLYPHS[name], { size, ...props });

const ActivityStep: React.FC<{ activity: LiveActivity }> = ({ activity }) => (
  <div className={`us-step is-${activity.status}`}>
    <span className="us-step-dot">
      {activity.status === "running" ? (
        <span className="us-spinner" />
      ) : (
        <Glyph
          name={activity.status === "done" ? "check" : "warn"}
          size="xs"
        />
      )}
    </span>
    <span>
      {activity.label}
      {activity.summary && activity.summary !== "Done"
        ? ` · ${activity.summary}`
        : ""}
    </span>
  </div>
);

const sourceLabel = (source: AskSource | null) =>
  source?.via === "bridge" ? `${source.agent} on this Mac` : "Manifest AI";

const UniversalSearch: React.FC = () => {
  const client = useApolloClient();
  const navigate = useNavigate();
  const location = useLocation();
  const { setMessage } = useMessage();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const requestIdRef = useRef(0);
  // Answers already fetched this session, by query, so typing back over a query is instant.
  const resultCacheRef = useRef(new Map<string, UniversalSearchPayload>());
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [activeIndex, setActiveIndex] = useState(0);
  const [searchState, setSearchState] = useState<SearchState>(EMPTY_SEARCH);
  // Products, papers and discussions from public sources (no AI key), after typing settles.
  const [webResults, setWebResults] = useState<LandscapeItem[]>([]);
  const webRequestIdRef = useRef(0);

  // The conversation with Manifest (kept in the client; the server stores nothing).
  const [turns, setTurns] = useState<AskTurn[]>([]);
  const [source, setSource] = useState<AskSource | null>(null);
  const historyRef = useRef<unknown[]>([]);
  const preferBridgeRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const turnIdRef = useRef(0);
  const agentNavigatedRef = useRef(false);

  const asking = turns.length > 0;
  const working = turns.some(
    (turn) => turn.status === "thinking" || turn.status === "answering",
  );

  const { data: ideasData } = useSafeQuery<IdeasResponse>(GET_IDEAS, {
    skip: !isOpen,
    fetchPolicy: "cache-first",
  });
  const ideasRef = useRef<IdeaListItem[]>([]);
  ideasRef.current = ideasData?.ideas ?? [];

  const [createIdea, { loading: isCreating }] = useMutation(CREATE_IDEA, {
    refetchQueries: [{ query: GET_IDEAS }],
  });

  const leaveConversation = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    historyRef.current = [];
    setTurns([]);
  }, []);

  const closePalette = useCallback(() => {
    setIsOpen(false);
    setQuery("");
    setActiveIndex(0);
    setSearchState(EMPTY_SEARCH);
    leaveConversation();
  }, [leaveConversation]);

  const handleOpenIdea = (ideaId: string) => {
    const sidebarState = sidebarVar();
    sidebarVar({ ...sidebarState, currentIdeaId: ideaId });
    closePalette();
    safeNavigate(navigate, setMessage, `/ideas/${ideaId}/description`);
  };

  const handleOpenConversation = (conversationId: string) => {
    closePalette();
    safeNavigate(navigate, setMessage, `/messages/${encodeURIComponent(conversationId)}`);
  };

  const handleCreateIdea = async (title: string, description?: string) => {
    try {
      const { data } = await createIdea({
        variables: {
          title: buildIdeaTitle(title),
          description,
        },
      });

      const newIdeaId = data?.createIdea?.ideaId;
      if (!newIdeaId) {
        throw new Error("Idea creation did not return an idea ID.");
      }

      const sidebarState = sidebarVar();
      sidebarVar({
        ...sidebarState,
        currentIdeaId: newIdeaId,
        allIdeaIds: [
          newIdeaId,
          ...sidebarState.allIdeaIds.filter((ideaId) => ideaId !== newIdeaId),
        ],
      });

      closePalette();
      safeNavigate(navigate, setMessage, `/ideas/${newIdeaId}/description`);
    } catch (error) {
      console.error("Failed to create idea from search:", error);
      setMessage(
        "Couldn't start an idea from search. Try again.",
        "error",
      );
    }
  };

  const updateTurn = (id: number, change: (turn: AskTurn) => AskTurn) =>
    setTurns((current) =>
      current.map((turn) => (turn.id === id ? change(turn) : turn)),
    );

  const handleAskEvent = (id: number, event: AskEvent) => {
    if (event.kind === "text") {
      updateTurn(id, (turn) => ({
        ...turn,
        status: "answering",
        answer: turn.answer + event.text,
      }));
    } else if (event.kind === "activity") {
      updateTurn(id, (turn) => {
        const others = turn.activities.filter(
          (activity) => activity.id !== event.activity.id,
        );
        const index = turn.activities.findIndex(
          (activity) => activity.id === event.activity.id,
        );
        const activities =
          index < 0
            ? [...others, event.activity]
            : turn.activities.map((a, i) => (i === index ? event.activity : a));
        return { ...turn, activities };
      });
    } else if (event.kind === "navigate") {
      // Show the page behind the panel; the conversation stays open.
      agentNavigatedRef.current = true;
      safeNavigate(navigate, setMessage, event.path);
    } else if (event.kind === "source") {
      setSource(event.source);
    } else if (event.kind === "refresh") {
      window.dispatchEvent(new Event("manifest:vault-sync-now"));
      void client
        .refetchQueries?.({ include: "active" })
        ?.catch?.(() => undefined);
    }
  };

  const ask = async (question: string) => {
    const trimmed = question.trim();
    if (!trimmed || working) {
      return;
    }
    turnIdRef.current += 1;
    const id = turnIdRef.current;
    setTurns((current) => [
      ...current,
      { id, question: trimmed, answer: "", activities: [], status: "thinking" },
    ]);
    setQuery("");
    setSearchState(EMPTY_SEARCH);

    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const result = await askManifest({
        question: trimmed,
        messages: historyRef.current,
        context: withIdeaTitle(
          contextFromPath(location.pathname),
          client.cache,
        ),
        onEvent: (event) => {
          if (!controller.signal.aborted) handleAskEvent(id, event);
        },
        signal: controller.signal,
        preferBridge: preferBridgeRef.current,
      });
      if (controller.signal.aborted) return;
      historyRef.current = result.messages;
      preferBridgeRef.current = result.source.via === "bridge";
      setSource(result.source);
      updateTurn(id, (turn) => ({
        ...turn,
        status: "done",
        answer:
          turn.answer.trim() ||
          (turn.activities.length
            ? "Done."
            : "I don't have an answer for that yet."),
      }));
    } catch (error) {
      if (controller.signal.aborted) return;
      const message =
        error instanceof AskUnavailableError || error instanceof Error
          ? error.message
          : "Manifest couldn't answer that. Try again.";
      const needsKey = error instanceof AskNeedsKeyError;
      updateTurn(id, (turn) => ({ ...turn, status: "error", error: message, needsKey }));
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  };

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, [isOpen]);

  useEffect(() => {
    if (agentNavigatedRef.current) {
      agentNavigatedRef.current = false;
      return;
    }
    closePalette();
    // Only a route change should close the palette.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);

  useEffect(() => {
    const handleGlobalKeyDown = (event: KeyboardEvent) => {
      // Only ⌘K on a Mac: Ctrl+K there deletes to the end of the line while typing.
      if (hasMod(event) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (isOpen) {
          inputRef.current?.focus();
          inputRef.current?.select();
        }
        setIsOpen(true);
        return;
      }

      if (event.key === "Escape" && isOpen) {
        event.preventDefault();
        closePalette();
        return;
      }

      if (
        !isOpen &&
        !event.defaultPrevented &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        event.key === "/" &&
        !isEditableTarget(event.target)
      ) {
        event.preventDefault();
        setIsOpen(true);
      }
    };

    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [closePalette, isOpen]);

  // Search your ideas as you type (fast, no AI cost). Asking is a separate, explicit step.
  useEffect(() => {
    if (!isOpen || asking) {
      // Each opening starts fresh, so an idea renamed meanwhile is never answered from memory.
      if (!isOpen) resultCacheRef.current.clear();
      return;
    }

    const trimmedQuery = deferredQuery.trim();
    setActiveIndex(0);

    if (!trimmedQuery) {
      setSearchState(EMPTY_SEARCH);
      return;
    }

    const currentRequestId = requestIdRef.current + 1;
    requestIdRef.current = currentRequestId;
    const known = resultCacheRef.current.get(trimmedQuery);
    if (known) {
      setSearchState({ results: known, loading: false, error: null });
      return;
    }
    // Your own ideas whose titles match show on this keystroke, from the ideas already loaded;
    // the server's answer (text matches, published ideas, messages) follows.
    const local = matchIdeasLocally(ideasRef.current, trimmedQuery);
    setSearchState((previous) => ({
      results: local.length || !previous.results ? { query: trimmedQuery, myIdeas: local, publishedIdeas: [], messages: [] } : previous.results,
      loading: true,
      error: null,
    }));

    const timer = window.setTimeout(async () => {
      try {
        const { data } = await client.query<UniversalSearchResponse>({
          query: UNIVERSAL_SEARCH,
          variables: {
            query: trimmedQuery,
            limit: RESULT_LIMIT,
            includeWeb: false,
          },
          fetchPolicy: "no-cache",
        });
        if (requestIdRef.current !== currentRequestId) {
          return;
        }
        if (!data) {
          throw new Error("Universal search returned no data.");
        }
        const cache = resultCacheRef.current;
        cache.set(trimmedQuery, data.universalSearch);
        if (cache.size > 50) cache.delete(cache.keys().next().value as string);
        setSearchState({
          results: data.universalSearch,
          loading: false,
          error: null,
        });
      } catch (error) {
        if (requestIdRef.current !== currentRequestId) {
          return;
        }
        console.error("Universal search failed:", error);
        setSearchState({
          results: null,
          loading: false,
          error: "Search results could not be loaded.",
        });
      }
    }, 120);

    return () => window.clearTimeout(timer);
  }, [asking, client, deferredQuery, isOpen]);

  useEffect(() => {
    const trimmed = deferredQuery.trim();
    const requestId = webRequestIdRef.current + 1;
    webRequestIdRef.current = requestId;
    setWebResults([]);
    if (!isOpen || asking || trimmed.length < 3) {
      return;
    }
    const timer = window.setTimeout(async () => {
      try {
        const { data } = await client.query({
          query: IDEA_LANDSCAPE,
          variables: { text: trimmed, query: trimmed },
          fetchPolicy: "cache-first",
        });
        if (webRequestIdRef.current === requestId) {
          setWebResults(
            mixResults((data?.ideaLandscape.items ?? []).filter((item) => item.source !== "Manifest")).slice(0, WEB_RESULT_LIMIT),
          );
        }
      } catch (error) {
        console.error("Public search failed:", error);
      }
    }, 600);
    return () => window.clearTimeout(timer);
  }, [asking, client, deferredQuery, isOpen]);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView?.({ block: "end" });
  }, [turns]);

  const recentIdeas = useMemo(
    () => (ideasData?.ideas || []).slice(0, 4),
    [ideasData?.ideas],
  );
  const trimmedQuery = query.trim();
  const searchResults = searchState.results;
  const context = contextFromPath(location.pathname);

  const paletteItems = useMemo<PaletteItem[]>(() => {
    if (asking) {
      return [];
    }

    if (!trimmedQuery) {
      const suggestions = context.ideaId
        ? [
            "What should I do next on this idea?",
            "Draft the pitch deck for this idea",
            "Who could I partner with?",
          ]
        : [
            "What should I work on next?",
            "Summarize my ideas",
            "What's new in my inbox?",
          ];
      return [
        ...suggestions.map((suggestion, index) => ({
          id: `suggest-${index}`,
          section: "Ask Manifest",
          icon: "ask" as const,
          title: suggestion,
          onSelect: () => ask(suggestion),
        })),
        ...recentIdeas.map((idea) => ({
          id: `recent-${idea.ideaId}`,
          section: "Recent",
          icon: "idea" as const,
          title: idea.title || "Untitled idea",
          subtitle: distinctSubtitle(
            idea.title || "Untitled idea",
            idea.description,
          ),
          onSelect: () => handleOpenIdea(idea.ideaId),
        })),
        {
          id: "new-blank-idea",
          section: "Recent",
          icon: "plus",
          title: "New blank idea",
          onSelect: () => handleCreateIdea("Untitled idea"),
        },
      ];
    }

    const items: PaletteItem[] = [
      {
        id: "ask",
        section: "Ask Manifest",
        icon: "ask",
        title: trimmedQuery,
        subtitle: "Answers and actions, same as voice",
        onSelect: () => ask(trimmedQuery),
      },
    ];

    searchResults?.myIdeas.forEach((idea) => {
      items.push({
        id: `my-idea-${idea.ideaId}`,
        section: "Your ideas",
        icon: "idea",
        title: idea.title,
        highlight: trimmedQuery,
        subtitle: distinctSubtitle(idea.title, idea.snippet),
        onSelect: () => handleOpenIdea(idea.ideaId),
      });
    });

    searchResults?.messages?.forEach((conversation) => {
      items.push({
        id: `message-${conversation.conversationId}`,
        section: "Messages",
        icon: "message",
        title: conversation.title,
        highlight: trimmedQuery,
        subtitle:
          distinctSubtitle(conversation.title, conversation.preview) ||
          (conversation.ideaTitle ? `Re: ${conversation.ideaTitle}` : undefined),
        onSelect: () => handleOpenConversation(conversation.conversationId),
      });
    });

    searchResults?.publishedIdeas.forEach((idea) => {
      items.push({
        id: `published-idea-${idea.ideaId}`,
        section: "Published",
        icon: "published",
        title: idea.title,
        highlight: trimmedQuery,
        subtitle: [idea.creatorName, distinctSubtitle(idea.title, idea.snippet)]
          .filter(Boolean)
          .join(" · "),
        onSelect: () =>
          handleCreateIdea(
            trimmedQuery || idea.title,
            buildSeedDescription(
              trimmedQuery || idea.title,
              searchResults,
              idea,
            ),
          ),
      });
    });

    webResults.forEach((item, index) => {
      const host = item.url && !item.url.startsWith("/") ? item.url.replace(/^https?:\/\/(www\.)?/, "").split("/")[0] : "";
      items.push({
        id: `web-${index}-${item.url || item.title}`,
        section: "From the web",
        icon: "arrow",
        title: item.title,
        highlight: trimmedQuery,
        subtitle: [host || item.source, host ? item.source : null, item.year, item.metric].filter(Boolean).join(" · "),
        onSelect: () => {
          if (!item.url) return;
          if (item.url.startsWith("/")) {
            closePalette();
            safeNavigate(navigate, setMessage, item.url);
          } else {
            window.open(item.url, "_blank", "noopener,noreferrer");
          }
        },
      });
    });

    items.push({
      id: "start-from-query",
      section: "New",
      icon: "plus",
      title: `New idea: ${buildIdeaTitle(trimmedQuery)}`,
      onSelect: () =>
        handleCreateIdea(
          trimmedQuery,
          buildSeedDescription(trimmedQuery, searchResults),
        ),
    });

    return items;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asking, context.ideaId, recentIdeas, searchResults, trimmedQuery, webResults]);

  useEffect(() => {
    if (activeIndex < paletteItems.length) {
      return;
    }
    setActiveIndex(0);
  }, [activeIndex, paletteItems.length]);

  useEffect(() => {
    return subscribeToVoiceSearchCommand(({ query: nextQuery }) => {
      setIsOpen(true);
      setQuery(nextQuery || "");
      setActiveIndex(0);
      window.setTimeout(() => {
        inputRef.current?.focus();
      }, 30);
    });
  }, []);

  const handlePaletteKeyDown = async (
    event: React.KeyboardEvent<HTMLDivElement | HTMLInputElement>,
  ) => {
    if (asking) {
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        await ask(query);
      } else if (event.key === "Backspace" && !query) {
        event.preventDefault();
        leaveConversation();
      }
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((current) =>
        paletteItems.length ? (current + 1) % paletteItems.length : 0,
      );
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((current) =>
        paletteItems.length
          ? (current - 1 + paletteItems.length) % paletteItems.length
          : 0,
      );
      return;
    }

    if (event.key === "Enter") {
      const item = paletteItems[activeIndex];
      if (!item) {
        return;
      }
      event.preventDefault();
      await item.onSelect();
    }
  };

  const renderStatus = () => {
    if (trimmedQuery && searchState.error) {
      return <div className="us-status">{searchState.error}</div>;
    }
    if (isCreating) {
      return <div className="us-status">Creating…</div>;
    }
    return null;
  };

  const renderResults = () => {
    let lastSection = "";
    return (
      <div role="listbox" aria-label="Universal search results">
        {paletteItems.map((item, index) => {
          const isActive = index === activeIndex;
          const showSection = item.section !== lastSection;
          lastSection = item.section;
          return (
            <React.Fragment key={item.id}>
              {showSection ? (
                <div className="us-section">{item.section}</div>
              ) : null}
              <button
                type="button"
                role="option"
                aria-selected={isActive}
                onMouseMove={() => setActiveIndex(index)}
                onClick={() => {
                  void item.onSelect();
                }}
                className="us-row"
              >
                <span
                  className={`us-row-icon${item.icon === "ask" ? " is-ai" : ""}`}
                >
                  <Glyph name={item.icon} />
                </span>
                <span className="us-row-text">
                  <span className="us-row-title">
                    <Highlighted text={item.title} query={item.highlight} />
                  </span>
                  {item.subtitle ? (
                    <span className="us-row-sub">{item.subtitle}</span>
                  ) : null}
                </span>
                <span className="us-row-key" aria-hidden="true">
                  {item.icon === "ask" ? "Ask ↵" : "↵"}
                </span>
              </button>
            </React.Fragment>
          );
        })}
        {trimmedQuery && searchState.loading && !searchResults ? (
          <div className="us-status">Searching your ideas…</div>
        ) : null}
      </div>
    );
  };

  const renderThread = () => (
    <div className="us-thread" aria-live="polite">
      {turns.map((turn) => (
        <div key={turn.id}>
          <div className="us-question">{turn.question}</div>
          {turn.activities.length ? (
            <div className="us-steps">
              {turn.activities.map((activity) => (
                <ActivityStep key={activity.id} activity={activity} />
              ))}
            </div>
          ) : null}
          {turn.status === "error" && turn.needsKey ? (
            <AiKeyNeeded
              className="us-key-needed"
              heading="Add your OpenAI key to ask Manifest"
              onNavigate={closePalette}
            />
          ) : turn.status === "error" ? (
            <div className="us-answer is-error">{turn.error}</div>
          ) : turn.answer ? (
            <div className="us-answer">
              <AnswerText text={turn.answer} />
            </div>
          ) : (
            <div className="us-thinking">Thinking…</div>
          )}
        </div>
      ))}
      <div ref={threadEndRef} />
    </div>
  );

  const placeholder = asking ? "Ask a follow-up" : "Search or ask Manifest";
  const showGhost = !asking && Boolean(trimmedQuery) && activeIndex === 0;

  const paletteOverlay =
    isOpen && typeof document !== "undefined"
      ? createPortal(
          <div
            className="us-curtain"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) {
                closePalette();
              }
            }}
          >
            <div className={`us-shell${working ? " is-thinking" : ""}`}>
              <div className="us-glow" aria-hidden="true" />
              <div className="us-ring" aria-hidden="true" />
              <div
                className="us-panel"
                role="dialog"
                aria-modal="true"
                aria-labelledby="universal-search-title"
                onKeyDown={handlePaletteKeyDown}
              >
                <p id="universal-search-title" className="sr-only">
                  Search or ask Manifest
                </p>
                <div className="us-field">
                  <span className="us-field-icon">
                    <Glyph
                      name={asking ? "ask" : "search"}
                      size="md"
                    />
                  </span>
                  <label
                    htmlFor="universal-search-input"
                    className="us-input-wrap"
                  >
                    <span className="sr-only">Query</span>
                    <input
                      id="universal-search-input"
                      ref={inputRef}
                      type="text"
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      placeholder={placeholder}
                      className="us-input"
                      aria-label="Search everything"
                      autoComplete="off"
                      spellCheck={false}
                    />
                    {showGhost ? (
                      <span className="us-ghost" aria-hidden="true">
                        <span className="invisible">{query}</span>
                        <span className="us-ghost-hint"> — Ask Manifest</span>
                      </span>
                    ) : null}
                  </label>
                  {query ? (
                    <button
                      type="button"
                      onClick={() => setQuery("")}
                      className="us-clear"
                      aria-label="Clear search"
                    >
                      <Glyph name="clear" size="xs" />
                    </button>
                  ) : null}
                </div>

                <div className="us-body">
                  {asking ? renderThread() : renderResults()}
                  {renderStatus()}
                </div>

                <div className="us-footer">
                  <span className="us-footer-source">
                    {sourceLabel(source)} · same as voice
                  </span>
                  {asking ? (
                    <>
                      <span className="us-kbd">
                        <kbd>↵</kbd> Send
                      </span>
                      <span className="us-kbd">
                        <kbd>⌫</kbd> Back to search
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="us-kbd">
                        <kbd>↑</kbd>
                        <kbd>↓</kbd> Move
                      </span>
                      <span className="us-kbd">
                        <kbd>↵</kbd> Open
                      </span>
                    </>
                  )}
                  <span className="us-kbd">
                    <kbd>esc</kbd> Close
                  </span>
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <div className="flex w-full min-w-0 items-center justify-end gap-2">
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className="hidden min-h-10 w-full min-w-0 items-center gap-2 rounded-md border border-transparent bg-stone50 px-3 py-1 text-left transition-colors hover:border-stone200 dark:bg-neutral800 dark:hover:border-neutral700 md:flex"
        aria-label="Search ideas, messages, and the web"
      >
        <div className="flex h-6 w-6 flex-none items-center justify-center">
          <Glyph
            name="search"
            className="text-gray500 dark:text-gray300"
          />
        </div>
        <span className="min-w-0 flex-1 truncate text-left text-[0.9375rem] font-medium tracking-[-0.01em] text-neutral800 dark:text-white/95">
          Search or ask
        </span>
        <span
          className="flex-none text-xs text-gray400 dark:text-gray500"
          aria-hidden="true"
        >
          {isApple() ? "⌘K" : "Ctrl+K"}
        </span>
      </button>

      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-stone200 bg-white/80 transition-all hover:-translate-y-0.5 hover:border-stone300 dark:border-white/10 dark:bg-white/5 dark:hover:border-white/20 md:hidden"
        aria-label="Open universal search"
      >
        <Glyph
          name="search"
          size="md"
          className="text-gray500 dark:text-gray300"
        />
      </button>

      {paletteOverlay}
    </div>
  );
};

export default UniversalSearch;

/** Your ideas whose title contains every word of the query, best (title starts with it) first. */
export function matchIdeasLocally(ideas: IdeaListItem[], query: string, limit = 6): SearchIdeaResult[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const whole = query.trim().toLowerCase();
  return ideas
    .filter((idea) => {
      const title = (idea.title || "").toLowerCase();
      return words.every((word) => title.includes(word));
    })
    .sort((a, b) => Number((b.title || "").toLowerCase().startsWith(whole)) - Number((a.title || "").toLowerCase().startsWith(whole)))
    .slice(0, limit)
    .map((idea) => ({ ideaId: idea.ideaId, title: idea.title, snippet: "", matchedIn: "title", createdAt: "", userId: "", isPublished: Boolean(idea.isPublished) }));
}
