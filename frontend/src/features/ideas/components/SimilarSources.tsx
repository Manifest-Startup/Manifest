import React, { useState } from "react";
import { Link } from "react-router-dom";
import type { LandscapeItem } from "features/core/apollo/operationTypes";

export const hostOf = (url?: string | null) => {
  if (!url || url.startsWith("/")) return "";
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

/** The site's icon, or the source's initial while it loads or when there is none. */
const Favicon: React.FC<{ item: LandscapeItem }> = ({ item }) => {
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

/** One numbered source, read like a citation: where it is, what it is, why it showed up. */
export const SourceCard: React.FC<{ item: LandscapeItem; number: number }> = ({ item, number }) => {
  const where = item.source === "Manifest" ? "Manifest" : hostOf(item.url) || item.source;
  const meta = [where, item.source !== where ? item.source : null, item.year, item.metric]
    .filter(Boolean)
    .join(" · ");
  const body = (
    <>
      <span className="manifest-source-head">
        <Favicon item={item} />
        <span className="manifest-source-meta">{meta}</span>
        <span className="manifest-source-number">{number}</span>
      </span>
      <span className="manifest-source-title">{item.title}</span>
      {item.snippet ? <span className="manifest-source-snippet">{item.snippet}</span> : null}
    </>
  );

  return (
    <li className="manifest-source" style={{ "--i": number } as React.CSSProperties}>
      {item.url?.startsWith("/") ? (
        <Link className="manifest-source-link" to={item.url}>
          {body}
        </Link>
      ) : item.url ? (
        <a className="manifest-source-link" href={item.url} rel="noopener noreferrer" target="_blank">
          {body}
        </a>
      ) : (
        <div className="manifest-source-link">{body}</div>
      )}
    </li>
  );
};

export const SourceList: React.FC<{ items: LandscapeItem[] }> = ({ items }) => (
  <ol className="manifest-source-list">
    {items.map((item, index) => (
      <SourceCard item={item} number={index + 1} key={`${item.source}-${item.url || item.title}`} />
    ))}
  </ol>
);
