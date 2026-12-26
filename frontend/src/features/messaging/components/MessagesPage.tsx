import React, { useCallback, useMemo, useState } from "react";
import { ComposeIcon, MailIcon, SearchIcon } from "features/common-ui/icons";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useQuery } from "@apollo/client/react";

import { GET_GOALS, GET_MY_INBOX } from "features/core/apollo/queries";
import OpenMediaConnectPrompt from "features/open-media/OpenMediaConnectPrompt";
import { useOpenMediaLink } from "features/open-media/useOpenMediaLink";
import type { InboxConversation } from "features/core/apollo/operationTypes";

import { livePollInterval } from "features/core/live/useLiveUpdates";
import { MESSAGES_FALLBACK_POLL_MS, useLiveMessages } from "../hooks/useLiveMessages";
import GoalsPanel from "./GoalsPanel";
import InboxList from "./InboxList";
import InboxThread from "./InboxThread";
import { findEmailConversation } from "../utils/emailConversation";
import NewMessage from "./NewMessage";
import OutreachDraft, { pendingApproval } from "./OutreachDraft";
import "../inbox.css";
import LoadingState from "features/common-ui/LoadingState";
import Button from "features/common-ui/Button";
import EmptyCanvas from "features/common-ui/EmptyCanvas";

/** The same filters as Open Media's Messages: People are one person; Companies are a company's mail. */
const FILTERS = [
  { key: "all", label: "All" },
  { key: "people", label: "People" },
  { key: "companies", label: "Companies" },
  { key: "groups", label: "Groups" },
] as const;
type Filter = (typeof FILTERS)[number]["key"];

const matchesFilter = (conversation: InboxConversation, filter: Filter) => {
  if (filter === "people") return !conversation.group && !conversation.company;
  if (filter === "companies") return Boolean(conversation.company);
  if (filter === "groups") return conversation.group;
  return true;
};

/** One inbox: every Open Media chat and email conversation, assembled by Open Media. */
const MessagesPage: React.FC = () => {
  const { conversationId: routeId } = useParams<{ conversationId?: string }>();
  const selectedId = routeId ? decodeURIComponent(routeId) : undefined;
  const navigate = useNavigate();
  const openMedia = useOpenMediaLink();
  const [params, setParams] = useSearchParams();
  const draftId = routeId ? undefined : params.get("draft") ?? undefined;
  const composing = !routeId && params.get("new") !== null;
  // Same query (and cache) as the goals panel: the open draft is always the panel's version.
  const { data: goalsData, refetch: refetchGoals } = useQuery(GET_GOALS, {
    skip: !openMedia.ready,
    fetchPolicy: "cache-first",
  });
  const goals = goalsData?.goals ?? [];
  const waitingIds = goals.filter((g) => g.draft && pendingApproval(g)).map((g) => g.id);
  const draftGoal = draftId ? goals.find((g) => g.id === draftId && g.draft) : undefined;
  const compose = () => navigate("/messages?new");
  const openDraft = useCallback(
    (goalId?: string) => {
      if (routeId) navigate(goalId ? `/messages?draft=${encodeURIComponent(goalId)}` : "/messages");
      else setParams(goalId ? { draft: goalId } : {}, { replace: !goalId });
    },
    [navigate, routeId, setParams],
  );
  const afterDecision = useCallback(async () => {
    // Straight on to the next message waiting for an OK, as when going through them by voice.
    const result = await refetchGoals();
    const next = (result.data?.goals ?? []).find((g) => g.draft && pendingApproval(g) && g.id !== draftId);
    openDraft(next?.id);
  }, [draftId, openDraft, refetchGoals]);

  const [search, setSearch] = useState("");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const messagesLive = useLiveMessages(openMedia.ready);
  const { data, loading, error, refetch } = useQuery(GET_MY_INBOX, {
    variables: { limit: 100 },
    skip: !openMedia.ready,
    pollInterval: livePollInterval(messagesLive, MESSAGES_FALLBACK_POLL_MS),
    fetchPolicy: "cache-and-network",
    nextFetchPolicy: "cache-first",
  });

  const conversations = useMemo(() => data?.myInbox ?? [], [data]);
  const selected = conversations.find((c) => c.conversationId === selectedId);
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = useMemo(
    () =>
      conversations.filter((c) => {
        if (!matchesFilter(c, filter)) return false;
        // The open conversation stays listed after reading it clears its unread mark.
        if (unreadOnly && c.unreadCount === 0 && c.conversationId !== selectedId) return false;
        if (!words.length) return true;
        const text = [c.title, c.company, c.preview, c.ideaTitle].filter(Boolean).join(" ").toLowerCase();
        return words.every((word) => text.includes(word));
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [conversations, unreadOnly, selectedId, search, filter],
  );
  // Prepared and sent outreach is to people, so it shows under All and People.
  const showGoals = filter === "all" || filter === "people";
  const draftConversationId = draftGoal?.draft?.channel === "email"
    ? findEmailConversation(draftGoal.draft.to, conversations.map((c) => c.conversationId))
    : null;
  const open = useCallback(
    (conversation: InboxConversation) => navigate(`/messages/${encodeURIComponent(conversation.conversationId)}`),
    [navigate],
  );
  const back = () => navigate("/messages", { replace: true });

  if (!openMedia.ready) {
    return (
      <div className="manifest-page manifest-page-messages" data-testid="messages-page">
        <div className="mx-auto max-w-lg px-4 py-16">
          {openMedia.loading ? (
            <LoadingState variant="block" label="Loading messages…" />
          ) : !openMedia.enabled ? (
            <div className="manifest-empty px-6 py-10 text-center" data-testid="messages-unavailable">
              <p className="text-sm font-semibold text-neutral900 dark:text-white">Messages aren&apos;t available here</p>
              <p className="mt-2 text-sm text-gray500 dark:text-gray400">
                This Manifest server doesn&apos;t have Open Media turned on.
              </p>
            </div>
          ) : (
            <OpenMediaConnectPrompt
              purpose="see your chats and email, and message the people behind ideas"
              reconnect={Boolean(openMedia.status?.needsReconnect)}
              connectUrl={openMedia.connectUrl}
            />
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="manifest-page manifest-page-messages" data-testid="messages-page">
      <div className="om-inbox" data-open={Boolean(selectedId || draftGoal || composing)}>
        <aside className="om-list-pane" aria-label="Inbox">
          <div className="om-heading">
            <h1 className="om-title">Messages</h1>
            {/* Unread only, an envelope with a dot like Apple Mail's; filled while it's on (as in Open Media). */}
            <button
              type="button"
              className="om-round-button om-unread-button"
              aria-pressed={unreadOnly}
              aria-label="Unread only"
              title={unreadOnly ? "Show all" : "Unread only"}
              onClick={() => setUnreadOnly((value) => !value)}
              data-testid="inbox-unread-filter"
            >
              <MailIcon size="sm" />
            </button>
            <button
              type="button"
              className="om-round-button"
              aria-label="New message"
              title="New message"
              onClick={compose}
              data-testid="inbox-new-message"
            >
              <ComposeIcon size="sm" />
            </button>
          </div>
          <div className="om-search">
            <SearchIcon size="sm" />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") setSearch("");
              }}
              placeholder="Search messages"
              aria-label="Search messages"
              data-testid="inbox-search"
            />
          </div>
          <div className="om-chips" role="group" aria-label="Show">
            {FILTERS.map(({ key, label }) => (
              <button
                key={key}
                type="button"
                className="om-chip"
                aria-pressed={filter === key}
                onClick={() => setFilter(key)}
                data-testid={`inbox-filter-${key}`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="om-list">
            {showGoals ? <GoalsPanel selectedGoalId={draftGoal?.id} onOpenDraft={openDraft} /> : null}
            {showGoals && goals.some((g) => g.draft) && shown.length ? <p className="om-section-label om-inbox-label">Inbox</p> : null}
            <InboxList
              conversations={shown}
              filtered={Boolean(words.length) || unreadOnly || filter !== "all"}
              unreadOnly={unreadOnly && !words.length}
              filterLabel={!words.length && !unreadOnly && filter !== "all" ? FILTERS.find((f) => f.key === filter)?.label : undefined}
              loading={loading}
              error={error}
              selectedId={selectedId}
              onSelect={open}
              onRetry={() => void refetch()}
            />
          </div>
        </aside>
        {selectedId ? (
          <InboxThread key={selectedId} conversationId={selectedId} fallbackTitle={selected?.title} onBack={back} />
        ) : composing ? (
          <NewMessage conversations={conversations} onBack={back} onInboxChanged={refetch} />
        ) : draftGoal ? (
          <OutreachDraft
            key={draftGoal.id}
            goal={draftGoal}
            position={
              waitingIds.includes(draftGoal.id)
                ? { index: waitingIds.indexOf(draftGoal.id), total: waitingIds.length }
                : undefined
            }
            onBack={() => openDraft(undefined)}
            onDecided={() => void afterDecision()}
            conversationId={draftConversationId}
            onOpenConversation={(conversationId) => navigate(`/messages/${encodeURIComponent(conversationId)}`)}
            onOpenGoal={(goalId) => {
              void refetchGoals().then(() => openDraft(goalId));
            }}
          />
        ) : (
          <section className="om-thread-pane" data-testid="messages-empty-state">
            <EmptyCanvas art="bubbles" title="Select a conversation" copy="Pick one from the list, or write to someone new.">
              <Button variant="primary" onClick={compose}>
                <ComposeIcon size="sm" />
                New message
              </Button>
            </EmptyCanvas>
          </section>
        )}
      </div>
    </div>
  );
};

export default MessagesPage;
