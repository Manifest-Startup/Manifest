import React, { useMemo, useState } from "react";
import { useApolloClient } from "@apollo/client/react";
import Button from "features/common-ui/Button";
import type { LandscapeTurn } from "features/core/apollo/localState";
import type { IdeaLandscape, InsightCard, LandscapeInsight, LandscapeItem, LandscapeParagraph } from "features/core/apollo/operationTypes";
import InsightFigure, { ProductIcon, shortName } from "features/ideas/components/InsightVisuals";
import { External, NO_FOCUS, SourceList, SourceSummary, quotesBySource, type Focus } from "features/ideas/components/SimilarSources";
import { askLandscape } from "features/ideas/utils/landscape";

/** What sources say, then what we make of it, then what nobody knows: never mixed together. */
const asParagraphs = (insight: LandscapeInsight): LandscapeParagraph[] =>
  [
    { lead: "", basis: "observed" },
    { lead: "Our reading", basis: "reading" },
    { lead: "Still open", basis: "open" },
  ]
    .map(({ lead, basis }) => ({ lead, sentences: insight.take.filter((sentence) => sentence.basis === basis) }))
    .filter((paragraph) => paragraph.sentences.length);

/** What the listing says, without the seller's name in front. */
const aboutOf = (item: LandscapeItem) =>
  item.source === "App Store" ? item.snippet?.split(" · ").slice(1).join(" · ") || item.snippet : item.snippet;

const Card: React.FC<{
  card: InsightCard;
  items: LandscapeItem[];
  /** The figure above already gives its price and rating. */
  compared: boolean;
  focus: Focus;
  onFocus: (focus: Focus) => void;
}> = ({
  card,
  items,
  compared,
  focus,
  onFocus,
}) => {
  const item = items[card.source - 1];
  if (!item) return null;
  // What people say about this product, from the reviews already found.
  const reviews = items.filter((other) => other.kind === "complaint" && other.metric?.endsWith(`· ${item.title}`));
  const about = aboutOf(item);
  const lead = card.relation || card.problem || about;
  const more = [
    ["Solves", lead === card.problem ? null : card.problem],
    ["Listing", lead === about ? null : about],
  ].filter(([, text]) => text);
  const hasMore = Boolean(more.length || reviews.length || item.screenshot);
  return (
    <li
      className="manifest-insight-card"
      data-lit={focus.sources.includes(card.source) || undefined}
      onMouseEnter={() => onFocus({ sources: [card.source], sentence: null })}
      onMouseLeave={() => onFocus(NO_FOCUS)}
    >
      <ProductIcon item={item} />
      <div className="manifest-insight-card-text">
        <External className="manifest-insight-name" url={item.url}>
          {shortName(item)}
        </External>
        <p className="manifest-source-meta">
          {[card.audience, compared ? null : item.metric, item.source, compared ? null : item.year].filter(Boolean).join(" · ")}
        </p>
        {lead ? <p className="manifest-insight-lead">{lead}</p> : null}
        {card.difference ? <p>{card.difference}</p> : null}
        {hasMore ? (
          <details className="manifest-insight-more">
            <summary aria-label={`More about ${shortName(item)}`}>More</summary>
            {more.map(([label, text]) => <p key={label}>{label}: {text}</p>)}
            {reviews.map((review) => (
              <blockquote key={`${review.title}-${review.snippet}`}>
                “{review.snippet || review.title}”
                <span>{[review.metric?.split(" · ")[0], review.year].filter(Boolean).join(" · ")}</span>
              </blockquote>
            ))}
            {item.screenshot ? <img alt={`${shortName(item)}, from its store listing`} loading="lazy" src={item.screenshot} /> : null}
          </details>
        ) : null}
      </div>
    </li>
  );
};

/** The read itself: a few sentences, one picture, the results worth comparing. */
export const InsightRead: React.FC<{ data: IdeaLandscape; insight: LandscapeInsight }> = ({ data, insight }) => {
  const [focus, setFocus] = useState<Focus>(NO_FOCUS);
  const { items } = data;
  const paragraphs = useMemo(() => asParagraphs(insight), [insight]);
  const [lead, ...otherVisuals] = insight.visuals;
  const quotes = useMemo(() => quotesBySource(paragraphs), [paragraphs]);
  const compared = new Set(lead?.kind === "comparison" ? lead.rows.map((row) => row.source) : []);
  const answered = data.sources.filter((source) => source.ok).map((source) => source.name);
  const silent = data.sources.filter((source) => !source.ok).map((source) => source.name);
  return (
    <>
      <SourceSummary focus={focus} items={items} onFocus={setFocus} paragraphs={paragraphs} />
      {lead ? <InsightFigure items={items} visual={lead} /> : null}
      {insight.cards.length ? (
        <ul className="manifest-insight-cards">
          {insight.cards.map((card) => <Card card={card} compared={compared.has(card.source)} focus={focus} items={items} key={card.source} onFocus={setFocus} />)}
        </ul>
      ) : null}
      {items.length ? (
        <details className="manifest-insight-evidence">
          <summary>All the evidence ({items.length})</summary>
          {otherVisuals.map((visual) => <InsightFigure items={items} key={visual.kind} visual={visual} />)}
          {data.summary.length ? <SourceSummary focus={focus} items={items} onFocus={setFocus} paragraphs={data.summary} /> : null}
          <SourceList focus={focus} items={items} onFocus={setFocus} quotes={quotes} />
          <p className="manifest-source-footnote">
            Searched for {data.terms.join(", ")} in {answered.join(", ")}.
            {silent.length ? ` No answer from ${silent.join(", ")}.` : ""}
            {data.summaryBy === "ai" ? " AI wrote the summary from these sources, so check one before you rely on it." : ""}
          </p>
        </details>
      ) : null}
    </>
  );
};

const Turn: React.FC<{ turn: LandscapeTurn }> = ({ turn }) => (
  <section className="manifest-insight-turn">
    <h4>{turn.question}</h4>
    {turn.loading ? <p className="manifest-insight-status" role="status">Looking into it…</p> : null}
    {turn.error ? <p className="manifest-insight-status" role="alert">{turn.error}</p> : null}
    {turn.data?.insight?.take.length ? <InsightRead data={turn.data} insight={turn.data.insight} /> : null}
    {turn.data && !turn.data.insight?.take.length ? (
      <p className="manifest-insight-status">These sources had nothing on that. That doesn’t settle it; other words may find more.</p>
    ) : null}
  </section>
);

/** Follow-up questions about this idea, and one suggested next step. Nothing here contacts anyone. */
export const InsightFollowUp: React.FC<{ ideaId: string; insight: LandscapeInsight; thread: LandscapeTurn[] }> = ({
  ideaId,
  insight,
  thread,
}) => {
  const client = useApolloClient();
  const [question, setQuestion] = useState("");
  const busy = thread.some((turn) => turn.loading);
  const next = [...thread].reverse().find((turn) => turn.data?.insight?.nextStep)?.data?.insight?.nextStep ?? insight.nextStep;
  const suggestion = next && !thread.some((turn) => turn.question === next.question) ? next : null;
  const ask = (text: string) => {
    setQuestion("");
    void askLandscape(client, ideaId, text);
  };
  return (
    <div className="manifest-insight-follow">
      {thread.map((turn) => <Turn key={turn.question} turn={turn} />)}
      {suggestion && !busy ? (
        <div className="manifest-insight-next">
          <p>{suggestion.text}.</p>
          <Button onClick={() => ask(suggestion.question)} variant="secondary">{suggestion.question}</Button>
        </div>
      ) : null}
      <form
        className="manifest-insight-ask"
        onSubmit={(event) => {
          event.preventDefault();
          if (question.trim() && !busy) ask(question);
        }}
      >
        <input
          aria-label="Ask about these findings"
          disabled={busy}
          maxLength={300}
          onChange={(event) => setQuestion(event.target.value)}
          placeholder="Ask about these findings"
          value={question}
        />
        <Button disabled={busy || !question.trim()} type="submit" variant="ghost">Ask</Button>
      </form>
    </div>
  );
};
