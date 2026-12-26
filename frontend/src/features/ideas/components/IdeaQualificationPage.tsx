import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useMutation } from "@apollo/client/react";
import { useSafeQuery } from "features/common-ui/api/useSafeQuery";
import Button from "features/common-ui/Button";
import { isApple } from "features/ideas/utils/noteFocus";
import {
  CONTINUE_IDEA_QUALIFICATION,
  CREATE_IDEA,
  GET_IDEA_QUALIFICATION_SESSION,
  LINK_IDEA_QUALIFICATION,
  START_IDEA_QUALIFICATION,
} from "features/core/apollo/queries";
import { scrollBehavior } from "utils/motion";
import LoadingState from "features/common-ui/LoadingState";

type Role = "assistant" | "user" | string;

interface TranscriptItem {
  role: Role;
  content: string;
  ts?: string | null;
}

interface QualificationSession {
  id: string;
  ideaId?: string | null;
  status: "in_progress" | "complete" | "abandoned" | string;
  initialIdeaText: string;
  nextQuestion: string | null;
  turnCount: number;
  qualificationScore: number | null;
  qualificationExplanation: string | null;
  transcript: TranscriptItem[];
}

const IdeaQualificationPage: React.FC = () => {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const sessionId = params.get("session");

  const [seedText, setSeedText] = useState("");
  const [reply, setReply] = useState("");
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  const {
    data,
    loading: loadingSession,
    refetch,
  } = useSafeQuery(GET_IDEA_QUALIFICATION_SESSION, {
    variables: { sessionId },
    skip: !sessionId,
    fetchPolicy: "cache-and-network",
  });

  const [startSession, { loading: starting, error: startError }] = useMutation(
    START_IDEA_QUALIFICATION,
  );
  const [continueSession, { loading: continuing, error: continueError }] =
    useMutation(CONTINUE_IDEA_QUALIFICATION);
  const [createIdea, { loading: creatingIdea }] = useMutation(CREATE_IDEA);
  const [linkSession] = useMutation(LINK_IDEA_QUALIFICATION);

  const session: QualificationSession | undefined = (
    data as { ideaQualificationSession?: QualificationSession } | undefined
  )?.ideaQualificationSession;

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: scrollBehavior() });
  }, [session?.transcript?.length, session?.status]);

  const onStart = async () => {
    const text = seedText.trim();
    if (!text) return;
    // A failed start (e.g. no OpenAI key) saves nothing; the error shows below the form.
    const result = await startSession({
      variables: { initialIdeaText: text },
    }).catch(() => null);
    const started = result?.data as
      { startIdeaQualification?: QualificationSession } | undefined;
    const newId = started?.startIdeaQualification?.id;
    if (newId) {
      setParams({ session: newId });
      setSeedText("");
    }
  };

  const onReply = async () => {
    if (!sessionId) return;
    const text = reply.trim();
    if (!text) return;
    // When the guide can't answer, nothing is saved: keep the reply so it can be sent again.
    const result = await continueSession({
      variables: { sessionId, userMessage: text },
    }).catch(() => null);
    if (!result?.data) return;
    setReply("");
    await refetch();
  };

  const onConvertToIdea = async () => {
    if (!session) return;
    if (session.ideaId) {
      navigate(`/ideas/${session.ideaId}`);
      return;
    }
    const title =
      session.initialIdeaText.length > 60
        ? session.initialIdeaText.slice(0, 57) + "..."
        : session.initialIdeaText;
    const result = await createIdea({
      variables: { title, description: session.initialIdeaText },
    });
    const ideaId = (
      result.data as { createIdea?: { ideaId?: string } } | undefined
    )?.createIdea?.ideaId;
    if (ideaId) {
      // Tie the conversation to the new idea so its fields, score and memories belong to it.
      await linkSession({ variables: { sessionId: session.id, ideaId } }).catch(
        () => null,
      );
      navigate(`/ideas/${ideaId}`);
    } else {
      navigate("/ideas");
    }
  };

  const onAbandon = () => {
    setParams({});
  };

  const errorMessage =
    (startError && startError.message) ||
    (continueError && continueError.message) ||
    null;

  if (!sessionId) {
    return (
      <section className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-6 sm:px-5">
        <header className="flex flex-col gap-2">
          <h1 className="manifest-page-title">Think your idea through</h1>
          <p className="text-sm leading-relaxed text-neutral600 dark:text-gray300">
            Tell the idea guide what you want to build. It researches the
            market, helps you find where you fit as the founder, and gives you
            an honest read when it has enough to go on.
          </p>
        </header>
        <textarea
          aria-label="Your idea"
          value={seedText}
          onChange={(e) => setSeedText(e.target.value)}
          placeholder="Describe your idea in a sentence or two…"
          rows={5}
          className="w-full resize-none rounded-xl border border-stone200 bg-white/90 px-4 py-3 text-sm leading-relaxed text-neutral900 shadow-none focus:border-accent-300 focus:outline-none focus:ring-2 focus:ring-accent-200 dark:border-neutral700 dark:bg-neutral900/85 dark:text-white"
        />
        <div className="flex items-center justify-end gap-3">
          <Button
            type="button"
            variant="primary"
            disabled={starting || !seedText.trim()}
            onClick={onStart}
          >
            {starting ? "Starting…" : "Start with the guide"}
          </Button>
        </div>
        {errorMessage ? (
          <p className="text-sm text-red-600 dark:text-red-400">
            {errorMessage}
          </p>
        ) : null}
      </section>
    );
  }

  if (loadingSession && !session) {
    return (
      <section className="mx-auto w-full max-w-2xl px-4 py-6 sm:px-5">
        <LoadingState variant="page" label="Loading your conversation…" />
      </section>
    );
  }

  if (!session) {
    return (
      <section className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-4 py-6 sm:px-5">
        <p className="text-sm text-neutral600 dark:text-gray300">
          Session not found.
        </p>
        <div>
          <Button variant="secondary" onClick={onAbandon}>
            Start a new session
          </Button>
        </div>
      </section>
    );
  }

  const isComplete = session.status === "complete";

  return (
    <section className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-4 py-8">
      <header className="flex items-center justify-between">
        <h1 className="manifest-page-title">
          Idea guide — turn {session.turnCount}
        </h1>
        <span
          className={`rounded-full px-3 py-1 text-xs font-semibold ${
            isComplete
              ? "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300"
              : "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300"
          }`}
        >
          {isComplete ? "Complete" : "In progress"}
        </span>
      </header>

      <div className="flex flex-col gap-3 rounded-xl border border-stone200 bg-white/70 p-4 shadow-none dark:border-neutral700 dark:bg-neutral900/70">
        {session.transcript.map((item, idx) => (
          <TranscriptBubble key={`${item.role}-${idx}`} item={item} />
        ))}
        <div ref={transcriptEndRef} />
      </div>

      {isComplete ? (
        <CompletionPanel
          score={session.qualificationScore}
          explanation={session.qualificationExplanation}
          onConvert={onConvertToIdea}
          converting={creatingIdea}
        />
      ) : (
        <div className="flex flex-col gap-3">
          <textarea
            aria-label="Your answer"
            value={reply}
            onChange={(e) => setReply(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                onReply();
              }
            }}
            placeholder={`Type your reply… (${isApple() ? "⌘Return" : "Ctrl+Enter"} to send)`}
            rows={3}
            disabled={continuing}
            className="w-full resize-none rounded-xl border border-stone200 bg-white/90 px-4 py-3 text-sm leading-relaxed text-neutral900 shadow-none focus:border-accent-300 focus:outline-none focus:ring-2 focus:ring-accent-200 disabled:opacity-50 dark:border-neutral700 dark:bg-neutral900/85 dark:text-white"
          />
          <div className="flex items-center justify-between gap-3">
            <Button variant="ghost" onClick={onAbandon} disabled={continuing}>
              Start over
            </Button>
            <Button
              variant="primary"
              onClick={onReply}
              disabled={continuing || !reply.trim()}
            >
              {continuing ? "Thinking…" : "Send"}
            </Button>
          </div>
        </div>
      )}

      {errorMessage ? (
        <p className="text-sm text-red-600 dark:text-red-400">{errorMessage}</p>
      ) : null}
    </section>
  );
};

const TranscriptBubble: React.FC<{ item: TranscriptItem }> = ({ item }) => {
  const isUser = item.role === "user";
  return (
    <div className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
      <div
        className={`max-w-[85%] whitespace-pre-wrap rounded-xl px-4 py-3 text-sm leading-relaxed ${
          isUser
            ? "bg-neutral900 text-white dark:bg-white dark:text-neutral900"
            : "border border-theme-primary bg-theme-tertiary text-theme-primary"
        }`}
      >
        {item.content}
      </div>
    </div>
  );
};

const CompletionPanel: React.FC<{
  score: number | null;
  explanation: string | null;
  onConvert: () => void;
  converting: boolean;
}> = ({ score, explanation, onConvert, converting }) => {
  const band = useMemo(() => {
    if (score === null || score === undefined) return "Unscored";
    if (score >= 80) return "Strong";
    if (score >= 60) return "Promising";
    if (score >= 40) return "Significant gaps";
    return "Not yet ready";
  }, [score]);

  return (
    <div className="flex flex-col gap-4 rounded-xl border border-stone200 bg-white/90 p-5 shadow-none dark:border-neutral700 dark:bg-neutral900/85">
      <div className="flex items-baseline justify-between gap-4">
        <div>
          <p className="text-xs font-semibold normal-case text-gray500 dark:text-gray400">
            Qualification score
          </p>
          <p className="mt-1 text-3xl font-semibold text-neutral900 dark:text-white">
            {score ?? "—"}
            <span className="ml-2 text-sm font-medium text-gray500 dark:text-gray400">
              / 100
            </span>
          </p>
        </div>
        <span className="rounded-full bg-stone100 px-3 py-1 text-xs font-semibold text-neutral700 dark:bg-neutral800 dark:text-gray200">
          {band}
        </span>
      </div>
      {explanation ? (
        <p className="text-sm leading-relaxed text-neutral700 dark:text-gray200">
          {explanation}
        </p>
      ) : null}
      <div className="flex items-center justify-end gap-3">
        <Button variant="primary" onClick={onConvert} disabled={converting}>
          {converting ? "Creating…" : "Convert to an idea"}
        </Button>
      </div>
    </div>
  );
};

export default IdeaQualificationPage;
