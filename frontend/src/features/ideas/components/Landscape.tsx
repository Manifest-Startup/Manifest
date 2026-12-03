import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useReactiveVar } from "@apollo/client/react";
import { client } from "features/core/apollo/client";
import { landscapePanelRequestVar, landscapeVar } from "features/core/apollo/localState";
import type { LandscapeItem } from "features/core/apollo/operationTypes";
import { appendCitationToNote } from "features/ideas/utils/noteDictation";
import {
  LANDSCAPE_KINDS,
  countByKind,
  getLandscapeEntry,
  highlights,
  kindLabel,
  refreshLandscape,
  sortByKind,
} from "features/ideas/utils/landscape";

const hostOf = (url?: string | null) => {
  if (!url || url.startsWith("/")) return "";
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

const isInternal = (url?: string | null) => Boolean(url && url.startsWith("/"));

/** A small mark for where a result came from: the site's icon, or the source's initial. */
const SourceMark: React.FC<{ item: LandscapeItem }> = ({ item }) => {
  const [failed, setFailed] = useState(false);
  const host = hostOf(item.url);
  const icon = host && item.kind === "product" ? `https://${host}/favicon.ico` : "";
  return (
    <span className="manifest-landscape-mark" data-source={item.source} aria-hidden="true">
      <span>{item.source.slice(0, 1)}</span>
      {icon && !failed ? <img alt="" loading="lazy" src={icon} onError={() => setFailed(true)} /> : null}
    </span>
  );
};

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** "6 products, 6 papers and 4 discussions" from the counts. */
export const landscapeSentence = (items: LandscapeItem[]) => {
  const counts = countByKind(items);
  const parts = [
    counts.product && plural(counts.product, "product", "products"),
    counts.research && plural(counts.research, "paper", "papers"),
    counts.discussion && plural(counts.discussion, "discussion", "discussions"),
    counts.idea && plural(counts.idea, "idea on Manifest", "ideas on Manifest"),
    counts.concept && plural(counts.concept, "concept", "concepts"),
  ].filter(Boolean) as string[];
  if (!parts.length) return "";
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
};

const LandscapeRow: React.FC<{ item: LandscapeItem; index: number }> = ({ item, index }) => {
  const [cited, setCited] = useState<"idle" | "done" | "closed">("idle");
  const meta = [kindLabel(item.kind), item.source, item.year, item.metric].filter(Boolean).join(" · ");
  const title = <span className="manifest-landscape-title">{item.title}</span>;
  const cite = () => {
    setCited(appendCitationToNote(item.title, item.url || "", item.source) ? "done" : "closed");
    window.setTimeout(() => setCited("idle"), 1800);
  };

  return (
    <li className="manifest-landscape-row" style={{ "--i": index } as React.CSSProperties}>
      <SourceMark item={item} />
      <div className="manifest-landscape-text">
        {item.url && isInternal(item.url) ? (
          <Link to={item.url}>{title}</Link>
        ) : item.url ? (
          <a href={item.url} rel="noopener noreferrer" target="_blank">
            {title}
          </a>
        ) : (
          title
        )}
        <span className="manifest-landscape-meta">{meta}</span>
        {item.snippet ? <span className="manifest-landscape-snippet">{item.snippet}</span> : null}
      </div>
      <button
        type="button"
        className="manifest-landscape-cite"
        onClick={cite}
        aria-label={`Cite ${item.title} in your note`}
        title="Add this source to the end of your note"
      >
        {cited === "done" ? "Added" : cited === "closed" ? "Open the note" : "Cite"}
      </button>
    </li>
  );
};

/** The right-hand panel's live view: search, filters, cited results and which sources answered. */
export const LandscapeExplorer: React.FC<{ ideaId: string }> = ({ ideaId }) => {
  const state = useReactiveVar(landscapeVar);
  const entry = getLandscapeEntry(state, ideaId);
  const data = entry.data;
  const [draft, setDraft] = useState("");
  const [kind, setKind] = useState("all");

  useEffect(() => {
    setDraft(entry.customQuery || data?.terms.join(", ") || "");
  }, [entry.customQuery, data?.terms]);
  useEffect(() => setKind("all"), [ideaId]);

  const items = useMemo(() => sortByKind(data?.items ?? []), [data]);
  const counts = countByKind(items);
  const visible = kind === "all" ? items : items.filter((item) => item.kind === kind);

  if (!data && !entry.loading) return null;

  const search = (query: string | null) => void refreshLandscape(client, ideaId, { query });

  return (
    <section className="manifest-landscape" aria-labelledby="landscape-heading" aria-busy={entry.loading}>
      <h4 className="manifest-related-label" id="landscape-heading">
        Landscape <span>{items.length || ""}</span>
      </h4>

      <form
        className="manifest-landscape-search"
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          search(draft.trim() || null);
        }}
      >
        <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor">
          <circle cx="7" cy="7" r="4.5" strokeWidth="1.5" />
          <path d="m10.5 10.5 3 3" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        <input
          aria-label="Search the landscape"
          placeholder="Search companies, papers, launches"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
        {entry.loading ? <span className="manifest-landscape-spinner" role="status" aria-label="Searching" /> : null}
      </form>

      {data?.terms.length ? (
        <div className="manifest-landscape-terms">
          <span>{entry.customQuery ? "Your search" : "From your note"}</span>
          {data.terms.map((term) => (
            <button key={term} type="button" onClick={() => search(term)} title={`Search only “${term}”`}>
              {term}
            </button>
          ))}
          {entry.customQuery ? (
            <button type="button" className="is-reset" onClick={() => search(null)}>
              Use my note
            </button>
          ) : null}
        </div>
      ) : null}

      {items.length ? (
        <div className="manifest-landscape-filters" role="tablist" aria-label="Filter results">
          <button type="button" role="tab" aria-selected={kind === "all"} onClick={() => setKind("all")}>
            All <span>{items.length}</span>
          </button>
          {LANDSCAPE_KINDS.filter((k) => counts[k.id]).map((k) => (
            <button key={k.id} type="button" role="tab" aria-selected={kind === k.id} onClick={() => setKind(k.id)}>
              {k.label} <span>{counts[k.id]}</span>
            </button>
          ))}
        </div>
      ) : null}

      {visible.length ? (
        <ul className="manifest-landscape-list">
          {visible.map((item, index) => (
            <LandscapeRow item={item} index={index} key={`${item.source}-${item.url || item.title}`} />
          ))}
        </ul>
      ) : data && !entry.loading ? (
        <p className="manifest-landscape-empty">Nothing matched. Try fewer or broader words.</p>
      ) : null}

      {data?.sources.length ? (
        <footer className="manifest-landscape-sources">
          <p>
            Searched{" "}
            {data.sources.map((source, index) => (
              <React.Fragment key={source.name}>
                {index ? " · " : ""}
                <span data-ok={source.ok}>
                  {source.name} {source.ok ? source.count : "unavailable"}
                </span>
              </React.Fragment>
            ))}
          </p>
          <p>Public matches for your words, not endorsements. Check a source before you rely on it.</p>
        </footer>
      ) : null}
    </section>
  );
};

/** Inside the note: one line on what exists around the idea, with the strongest matches. */
export const LandscapeStrip: React.FC<{ ideaId: string }> = ({ ideaId }) => {
  const state = useReactiveVar(landscapeVar);
  const entry = getLandscapeEntry(state, ideaId);
  const data = entry.data;
  if (!data && !entry.loading) return null;

  const items = data?.items ?? [];
  const top = highlights(items);
  const sentence = landscapeSentence(items);

  return (
    <aside className="manifest-landscape-strip" aria-label="Landscape for this idea" contentEditable={false}>
      <div className="manifest-landscape-strip-head">
        <span className="manifest-landscape-strip-label">Landscape</span>
        <p>
          {entry.loading && !data
            ? "Looking for companies, papers and launches like this…"
            : sentence
              ? `${sentence} match ${data!.terms.slice(0, 3).join(", ")}.`
              : "Nothing public matches this yet. That can be a good sign; try broader words."}
        </p>
        <button type="button" onClick={() => landscapePanelRequestVar(landscapePanelRequestVar() + 1)}>
          Explore
        </button>
      </div>
      {top.length ? (
        <ul>
          {top.map((item) => (
            <li key={`${item.source}-${item.url || item.title}`}>
              <a
                href={item.url || undefined}
                rel="noopener noreferrer"
                target={isInternal(item.url) ? undefined : "_blank"}
                title={[item.snippet, item.metric].filter(Boolean).join(" · ")}
              >
                <SourceMark item={item} />
                <span>{item.title}</span>
                <em>{item.metric || item.source}</em>
              </a>
            </li>
          ))}
        </ul>
      ) : null}
    </aside>
  );
};

/** Shown when no OpenAI key is set: the AI brief is optional, the landscape above still works. */
export const AiBriefPrompt: React.FC = () => (
  <p className="manifest-landscape-ai">
    Want a written competitor brief too? <Link to="/account#ai-key">Add your OpenAI key</Link> and Manifest will
    summarise the landscape for you.
  </p>
);
