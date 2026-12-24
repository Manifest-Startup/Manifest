import React, { useState } from "react";
import { Link } from "react-router-dom";
import type { LandscapeItem, LandscapeParagraph } from "features/core/apollo/operationTypes";

export const hostOf = (url?: string | null) => {
  if (!url || url.startsWith("/")) return "";
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

/** What is being pointed at: a source number (from a citation) or a sentence (from the summary). */
export interface Focus {
  sources: number[];
  sentence: string | null;
}

export const NO_FOCUS: Focus = { sources: [], sentence: null };

/** The site's icon, or the source's initial while it loads or when there is none. */
export const Favicon: React.FC<{ item: LandscapeItem }> = ({ item }) => {
  const [failed, setFailed] = useState(false);
  const host = hostOf(item.url);
  return (
    <span className="manifest-source-icon" data-source={item.source} aria-hidden="true">
      <span>{(item.source || "?").slice(0, 1)}</span>
      {host && !failed ? (
        <img alt="" loading="lazy" src={`https://${host}/favicon.ico`} onError={() => setFailed(true)} />
      ) : null}
    </span>
  );
};

/** Wrap the first case-insensitive match of `quote` in <mark>. */
const Marked: React.FC<{ text: string; quote?: string | null }> = ({ text, quote }) => {
  const at = quote ? text.toLowerCase().indexOf(quote.toLowerCase()) : -1;
  if (!quote || at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <mark className="manifest-source-mark">{text.slice(at, at + quote.length)}</mark>
      {text.slice(at + quote.length)}
    </>
  );
};

export const External: React.FC<{ url?: string | null; className?: string; children: React.ReactNode } & React.HTMLAttributes<HTMLElement>> = ({
  url,
  className,
  children,
  ...rest
}) =>
  url?.startsWith("/") ? (
    <Link className={className} to={url} {...rest}>
      {children}
    </Link>
  ) : url ? (
    <a className={className} href={url} rel="noopener noreferrer" target="_blank" {...rest}>
      {children}
    </a>
  ) : (
    <span className={className} {...rest}>
      {children}
    </span>
  );

/** End a summary sentence with one full stop, unless it already ends in ".", "?", "!" or "…". */
export const asSentence = (text: string) => {
  const trimmed = text.trimEnd();
  return /[.!?…]["”’)]*$/.test(trimmed) ? trimmed : `${trimmed}.`;
};

/** Perplexity-style read of the sources: bold lead-ins, sentences, numbered citations that open the page. */
export const SourceSummary: React.FC<{
  paragraphs: LandscapeParagraph[];
  items: LandscapeItem[];
  focus: Focus;
  onFocus: (focus: Focus) => void;
  /** Tells this block's sentences apart from another's. */
  id?: string;
}> = ({ paragraphs, items, focus, onFocus, id = "read" }) => {
  // The citation under the pointer: its source previews beneath the paragraph, like Perplexity.
  const [peek, setPeek] = useState<{ paragraph: number; source: number; quote: string | null } | null>(null);
  return (
  <div
    className="manifest-summary"
    onMouseLeave={() => {
      onFocus(NO_FOCUS);
      setPeek(null);
    }}
  >
    {paragraphs.map((paragraph, p) => (
      <p key={`${paragraph.lead}-${p}`} onMouseLeave={() => setPeek(null)}>
        {paragraph.lead ? <span className="manifest-summary-lead">{paragraph.lead}. </span> : null}
        {paragraph.sentences.map((sentence, s) => {
          const key = `${id}-${p}-${s}`;
          const lit = focus.sentence === key || sentence.citations.some((n) => focus.sources.includes(n));
          return (
            <React.Fragment key={key}>
              <span
                className="manifest-summary-sentence"
                data-lit={lit || undefined}
                onMouseEnter={() => onFocus({ sources: sentence.citations, sentence: key })}
              >
                {asSentence(sentence.text)}
                {sentence.citations.map((n) => {
                  const item = items[n - 1];
                  if (!item) return null;
                  return (
                    <External
                      key={n}
                      url={item.url}
                      className="manifest-cite"
                      aria-label={`Source ${n}: ${item.title}`}
                      title={item.title}
                      onMouseEnter={() => {
                        onFocus({ sources: [n], sentence: key });
                        setPeek({ paragraph: p, source: n, quote: n === sentence.citations[0] ? sentence.quote : null });
                      }}
                      onFocus={() => setPeek({ paragraph: p, source: n, quote: n === sentence.citations[0] ? sentence.quote : null })}
                    >
                      {n}
                    </External>
                  );
                })}
              </span>{" "}
            </React.Fragment>
          );
        })}
        {peek && peek.paragraph === p && items[peek.source - 1] ? (
          <SourcePeek item={items[peek.source - 1]} number={peek.source} quote={peek.quote} />
        ) : null}
      </p>
    ))}
  </div>
  );
};

/** The floating preview of one cited source. */
const SourcePeek: React.FC<{ item: LandscapeItem; number: number; quote: string | null }> = ({ item, number, quote }) => {
  const where = item.source === "Manifest" ? "Manifest" : hostOf(item.url) || item.source;
  return (
    <span className="manifest-cite-peek" role="tooltip">
      <span className="manifest-source-head">
        <Favicon item={item} />
        <span className="manifest-source-meta">{[where, item.year, item.metric].filter(Boolean).join(" · ")}</span>
        <span className="manifest-source-number">{number}</span>
      </span>
      <span className="manifest-source-title">
        <Marked text={item.title} quote={quote} />
      </span>
      {item.snippet ? (
        <span className="manifest-source-snippet">
          <Marked text={item.snippet} quote={quote} />
        </span>
      ) : null}
    </span>
  );
};

/** One numbered source, read like a citation; the words the summary used are marked. */
export const SourceCard: React.FC<{
  item: LandscapeItem;
  number: number;
  quote: string | null;
  lit: boolean;
  onFocus: (focus: Focus) => void;
}> = ({ item, number, quote, lit, onFocus }) => {
  const where = item.source === "Manifest" ? "Manifest" : hostOf(item.url) || item.source;
  const meta = [where, item.source !== where ? item.source : null, item.year, item.metric].filter(Boolean).join(" · ");
  return (
    <li
      className="manifest-source"
      data-lit={lit || undefined}
      id={`source-${number}`}
      style={{ "--i": number } as React.CSSProperties}
      onMouseEnter={() => onFocus({ sources: [number], sentence: null })}
      onMouseLeave={() => onFocus(NO_FOCUS)}
    >
      <External url={item.url} className="manifest-source-link">
        <span className="manifest-source-head">
          <Favicon item={item} />
          <span className="manifest-source-meta">{meta}</span>
          <span className="manifest-source-number">{number}</span>
        </span>
        <span className="manifest-source-title">
          <Marked text={item.title} quote={quote} />
        </span>
        {item.snippet ? (
          <span className="manifest-source-snippet">
            <Marked text={item.snippet} quote={quote && !item.title.toLowerCase().includes(quote.toLowerCase()) ? quote : null} />
          </span>
        ) : null}
      </External>
    </li>
  );
};

export const SourceList: React.FC<{
  items: LandscapeItem[];
  quotes?: Record<number, string>;
  focus?: Focus;
  onFocus?: (focus: Focus) => void;
  /** Numbers already shown as cards; the rest keep the numbers the text cites. */
  skip?: Set<number>;
}> = ({ items, quotes = {}, focus = NO_FOCUS, onFocus = () => undefined, skip }) => (
  <ol className="manifest-source-list">
    {items.map((item, index) => skip?.has(index + 1) ? null : (
      <SourceCard
        item={item}
        number={index + 1}
        quote={quotes[index + 1] ?? null}
        lit={focus.sources.includes(index + 1)}
        onFocus={onFocus}
        key={`${item.source}-${item.url}-${item.title}-${item.snippet}`}
      />
    ))}
  </ol>
);

/** Source number → the words the summary quoted from it. */
export const quotesBySource = (paragraphs: LandscapeParagraph[]) => {
  const quotes: Record<number, string> = {};
  for (const paragraph of paragraphs) {
    for (const sentence of paragraph.sentences) {
      const first = sentence.citations[0];
      if (first && sentence.quote && !quotes[first]) quotes[first] = sentence.quote;
    }
  }
  return quotes;
};
