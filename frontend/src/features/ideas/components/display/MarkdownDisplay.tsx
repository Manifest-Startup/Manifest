import React, { useId, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { FiDownload } from "react-icons/fi";
import {
  DocumentGenerationNotice,
  type DocumentGenerationState,
} from "./DocumentGenerationNotice";
import {
  hasPitchDeckSlideHeadings,
  parsePitchDeckDocument,
  parseSlideTitle,
} from "../../utils/pitchDeckDocument";
import "./documents.css";
import {
  useWikiLinks,
  useWikiMarkdown,
  WikiAnchor,
} from "../../knowledge/WikiLinkContext";
import { citedFor } from "../../knowledge/wikiLinks";
import { usePowerPoint } from "features/decks/usePowerPoint";
import InlineMessage from "features/common-ui/InlineMessage";

type MarkdownDisplayVariant = "default" | "pitch-deck" | "prd" | "legal";
interface MarkdownDisplayProps {
  content: unknown;
  fallbackMessage: string;
  title?: string;
  className?: string;
  variant?: MarkdownDisplayVariant;
  generationState?: DocumentGenerationState | null;
  /** Shown instead of `fallbackMessage` when there is no content and nothing is generating. */
  emptyState?: React.ReactNode;
  /** Backend document type; when the idea's knowledge graph has a cited copy, show that. */
  documentType?: string;
  /** The idea whose deck this is; lets it be downloaded as PowerPoint. */
  ideaId?: string;
}

// Keep source Markdown intact: headings inside code fences are not document sections.
const documentHeadings = (content: string) => {
  let fence = "";
  return content.split("\n").flatMap((line, index) => {
    const marker = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length)
        fence = "";
      return [];
    }
    const heading = !fence && line.match(/^(#{1,2})\s+(.+?)\s*#*$/);
    return heading
      ? [{ level: heading[1].length, title: heading[2], line: index + 1 }]
      : [];
  });
};

export const DocumentMarkdown: React.FC<{ content: string }> = ({
  content,
}) => <DocumentMarkdownBody content={useWikiMarkdown(content)} />;

const DocumentMarkdownBody: React.FC<{ content: string }> = ({ content }) => (
  <ReactMarkdown
    remarkPlugins={[remarkGfm]}
    components={{
      a: WikiAnchor,
      table: ({ children }) => (
        <div
          className="manifest-document-table"
          tabIndex={0}
          role="region"
          aria-label="Document table"
        >
          <table>{children}</table>
        </div>
      ),
    }}
  >
    {content}
  </ReactMarkdown>
);

const PowerPointButton: React.FC<{
  deck: string;
  ideaId: string;
  onError: (message: string) => void;
  title: string;
}> = ({
  deck,
  ideaId,
  onError,
  title,
}) => {
  const { download, preparing } = usePowerPoint(ideaId, title, deck);
  return (
    <button
      type="button"
      className="manifest-document-button"
      disabled={preparing}
      onClick={() => {
        onError("");
        download().catch(() => onError("Couldn't download the deck. Try again."));
      }}
    >
      <FiDownload aria-hidden="true" />
      {preparing ? "Preparing…" : "Download PowerPoint"}
    </button>
  );
};

// `content` is what the slides show (citations as links); `source` is the stored deck.
const PitchDeck: React.FC<{
  content: string;
  ideaId?: string;
  source: string;
  title?: string;
}> = ({
  content,
  ideaId,
  source,
  title,
}) => {
  const parsed = parsePitchDeckDocument(content, title);
  const [exportError, setExportError] = useState("");
  return (
    <div className="manifest-deck">
      <header className="manifest-document-header">
        <div>
          <h3>{parsed.documentTitle}</h3>
          <p>{parsed.sections.length} slides · Pitch deck draft</p>
        </div>
        {ideaId ? <PowerPointButton deck={source} ideaId={ideaId} onError={setExportError} title={parsed.documentTitle} /> : null}
      </header>
      {exportError && <InlineMessage tone="error">{exportError}</InlineMessage>}
      {parsed.sections.map((section, index) => {
        const { slideNumber, slideTitle } = parseSlideTitle(
          section.title,
          index,
        );
        return (
          <section
            className="manifest-slide"
            key={`${section.id}-${index}`}
            aria-label={`Slide ${slideNumber}: ${slideTitle}`}
          >
            <div className="manifest-slide-number">Slide {slideNumber}</div>
            <h4>{slideTitle}</h4>
            <div className="manifest-document-body">
              <DocumentMarkdown content={section.body} />
            </div>
          </section>
        );
      })}
    </div>
  );
};

export const MarkdownDisplay: React.FC<MarkdownDisplayProps> = ({
  content,
  fallbackMessage,
  title,
  className = "",
  variant = "default",
  generationState,
  documentType,
  ideaId,
  emptyState,
}) => {
  const prefix = useId();
  const { graph } = useWikiLinks();
  const markdown = useWikiMarkdown(
    (documentType && citedFor(graph, documentType, content)) ||
      (typeof content === "string" ? content : ""),
  );
  if (typeof content !== "string" || !content.trim()) {
    return generationState ? (
      <DocumentGenerationNotice
        state={generationState}
        title={title || "Document"}
        variant={variant === "default" ? "prd" : variant}
      />
    ) : (
      emptyState ?? <p className="manifest-document-empty">{fallbackMessage}</p>
    );
  }
  const headings = documentHeadings(markdown);
  const hasSourceTitle = headings[0]?.level === 1;
  const contents = hasSourceTitle ? headings.slice(1) : headings;
  const heading =
    (level: 1 | 2) =>
    ({
      children,
      node,
    }: {
      children?: React.ReactNode;
      node?: { position?: { start: { line: number } } };
    }) => {
      const id = `${prefix}-section-${headings.findIndex((item) => item.line === node?.position?.start.line)}`;
      return level === 1 ? (
        <h1 id={id}>{children}</h1>
      ) : (
        <h2 id={id}>{children}</h2>
      );
    };
  const notice = generationState ? (
    <DocumentGenerationNotice
      layout="inline"
      state={generationState}
      title={title || "Document"}
      variant={variant === "default" ? "prd" : variant}
    />
  ) : null;
  if (variant === "pitch-deck" && hasPitchDeckSlideHeadings(content))
    return (
      <div className={className}>
        {notice}
        <PitchDeck content={markdown} ideaId={ideaId} source={content} title={title} />
      </div>
    );
  return (
    <div
      className={`manifest-document manifest-document--${variant} ${className}`}
    >
      {notice}
      <header className="manifest-document-header">
        <div>
          <h3>
            {title ||
              (variant === "prd"
                ? "Product requirements document"
                : variant === "legal"
                  ? "Provisional Patent Draft"
                  : "Document")}
          </h3>
          {variant === "legal" && (
            <p>U.S. provisional draft · Inventor and attorney review needed</p>
          )}
        </div>
      </header>
      {contents.length > 1 && (
        <details className="manifest-document-contents">
          <summary>Contents</summary>
          <nav aria-label="Document contents">
            {contents.map((item, i) => (
              <a
                key={i}
                href={`#${prefix}-section-${i + (hasSourceTitle ? 1 : 0)}`}
              >
                {item.title}
              </a>
            ))}
          </nav>
        </details>
      )}
      <article className="manifest-document-body">
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            a: WikiAnchor,
            h1: heading(1),
            h2: heading(2),
            table: ({ children }) => (
              <div
                className="manifest-document-table"
                tabIndex={0}
                role="region"
                aria-label="Document table"
              >
                <table>{children}</table>
              </div>
            ),
          }}
        >
          {markdown}
        </ReactMarkdown>
      </article>
    </div>
  );
};
