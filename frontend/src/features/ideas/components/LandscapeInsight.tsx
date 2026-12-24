import React, { useMemo, useState } from "react";
import type { IdeaLandscape, InsightCard, InsightVisual, LandscapeInsight, LandscapeItem, LandscapeParagraph } from "features/core/apollo/operationTypes";
import InsightFigure, { ProductIcon, shortName } from "features/ideas/components/InsightVisuals";
import { External, NO_FOCUS, SourceList, SourceSummary, quotesBySource, type Focus } from "features/ideas/components/SimilarSources";

/** One conversation, in order: each sentence's own words say whether it's a fact, a hunch or unknown. */
const asParagraphs = (insight: LandscapeInsight): LandscapeParagraph[] => [{ lead: "", sentences: insight.take }];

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
          {[card.source, card.audience, compared ? null : item.metric, item.source, compared ? null : item.year].filter(Boolean).join(" · ")}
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

/** These compare the products in the cards, so they lead into them. */
const BESIDE_CARDS = new Set(["comparison", "positioning"]);

/** Puts each picture under the first paragraph about the same kind of evidence; the rest follow. */
const placeVisuals = (visuals: InsightVisual[], paragraphs: LandscapeParagraph[], items: LandscapeItem[]) => {
  const kindOf = (source?: number | null) => (source ? items[source - 1]?.kind : undefined);
  const placed: InsightVisual[][] = paragraphs.map(() => []);
  const rest = visuals.filter((visual) => {
    const kind = kindOf(visual.points[0]?.source ?? visual.rows[0]?.source);
    const at = paragraphs.findIndex((p) => p.sentences.some((s) => s.citations.some((n) => kind && kindOf(n) === kind)));
    if (at >= 0) placed[at].push(visual);
    return at < 0;
  });
  return [placed, rest] as const;
};

/** The read itself: a few sentences, one picture, the results worth comparing. */
export const InsightRead: React.FC<{ data: IdeaLandscape; insight: LandscapeInsight }> = ({ data, insight }) => {
  const [focus, setFocus] = useState<Focus>(NO_FOCUS);
  const { items } = data;
  const paragraphs = useMemo(() => asParagraphs(insight), [insight]);
  // The summary already quotes people.
  const visuals = insight.visuals.filter((visual) => visual.kind !== "quotes" || !data.summary.length);
  const beside = visuals.filter((visual) => BESIDE_CARDS.has(visual.kind));
  const [placed, rest] = placeVisuals(visuals.filter((visual) => !BESIDE_CARDS.has(visual.kind)), data.summary, items);
  const quotes = useMemo(() => quotesBySource(paragraphs), [paragraphs]);
  const compared = new Set(beside.flatMap((visual) => visual.kind === "comparison" ? visual.rows.map((row) => row.source) : []));
  const carded = new Set(insight.cards.map((card) => card.source));
  const answered = data.sources.filter((source) => source.ok).map((source) => source.name);
  const silent = data.sources.filter((source) => !source.ok).map((source) => source.name);
  const figures = (list: InsightVisual[]) =>
    list.map((visual) => <InsightFigure items={items} key={visual.takeaway} visual={visual} />);
  return (
    <>
      <SourceSummary focus={focus} items={items} onFocus={setFocus} paragraphs={paragraphs} />
      {insight.gap ? (
        <div className="manifest-insight-gap">
          <SourceSummary focus={focus} id="gap" items={items} onFocus={setFocus} paragraphs={[{ lead: "", sentences: insight.gap.sentences }]} />
          {insight.gap.visual ? <InsightFigure items={items} visual={insight.gap.visual} /> : null}
        </div>
      ) : null}
      {data.summary.map((paragraph, index) => (
        <React.Fragment key={`${paragraph.lead}-${index}`}>
          <SourceSummary focus={focus} id={`more-${index}`} items={items} onFocus={setFocus} paragraphs={[paragraph]} />
          {figures(placed[index])}
        </React.Fragment>
      ))}
      {figures(rest)}
      {figures(beside)}
      {insight.cards.length ? (
        <ul className="manifest-insight-cards">
          {insight.cards.map((card) => <Card card={card} compared={compared.has(card.source)} focus={focus} items={items} key={card.source} onFocus={setFocus} />)}
        </ul>
      ) : null}
      <SourceList focus={focus} items={items} onFocus={setFocus} quotes={quotes} skip={carded} />
      <p className="manifest-source-footnote">
        I searched for {data.terms.join(", ")} in {answered.join(", ")}.
        {silent.length ? ` ${silent.join(", ")} didn’t answer.` : ""}
        {data.summaryBy === "ai" ? " AI wrote this from the sources, so check one before you rely on it." : ""}
      </p>
    </>
  );
};
