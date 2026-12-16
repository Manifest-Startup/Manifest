import React, { useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { userFacingError } from "features/core/userFacingError";
import LoadingState from "features/common-ui/LoadingState";
import InlineMessage from "features/common-ui/InlineMessage";

// The backend's /*.md twins start with YAML front matter (title, canonical) for
// agents; it is metadata, not page copy.
export function stripFrontMatter(markdown: string): string {
  return markdown.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, "").trimStart();
}

interface MarkdownDocumentProps {
  path: string;
  title: string;
}

const MarkdownDocument: React.FC<MarkdownDocumentProps> = ({ path, title }) => {
  const [content, setContent] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    const load = async () => {
      setIsLoading(true);
      setError(null);

      try {
        const response = await fetch(path, { signal: controller.signal });
        if (!response.ok) {
          throw new Error(`Couldn't load the ${title.toLowerCase()}. Try again.`);
        }

        const text = await response.text();
        setContent(stripFrontMatter(text));
      } catch (loadError) {
        if (controller.signal.aborted) {
          return;
        }

        setError(userFacingError(loadError, `Couldn't load the ${title.toLowerCase()}. Try again.`));
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    };

    void load();

    return () => controller.abort();
  }, [path, title]);

  if (isLoading) {
    return (
      <div className="manifest-reading-surface">
        <p className="manifest-kicker">{title}</p>
        <LoadingState className="mt-4" label={`Loading the ${title.toLowerCase()}…`} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="manifest-reading-surface">
        <p className="manifest-kicker">{title}</p>
        <InlineMessage tone="error" className="mt-4">
          {error}
        </InlineMessage>
      </div>
    );
  }

  return (
    <div className="manifest-reading-surface">
      <div className="manifest-markdown">
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            // The page around the document already has the one <h1> (PageHeader).
            h1: ({ children }) => <h2>{children}</h2>,
            a: ({ children, href }) => (
              <a
                href={href}
                target={href?.startsWith("http") ? "_blank" : undefined}
                rel={href?.startsWith("http") ? "noreferrer" : undefined}
              >
                {children}
              </a>
            ),
            table: ({ children }) => (
              <div className="manifest-markdown-table">
                <table>{children}</table>
              </div>
            ),
          }}
        >
          {content}
        </ReactMarkdown>
      </div>
    </div>
  );
};

export default MarkdownDocument;
