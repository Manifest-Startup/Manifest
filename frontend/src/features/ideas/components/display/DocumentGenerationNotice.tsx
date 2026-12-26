import React, { useEffect, useState } from "react";

export interface DocumentGenerationState {
  startedAt: number;
  pendingDocuments: string[];
  mode: "initial" | "refresh";
}

/** Faint lines where text will be: opening an idea, and drafting a document. */
export const DocumentLines: React.FC<{ label?: string }> = ({ label }) => (
  <div
    className="manifest-idea-skeleton"
    {...(label ? { role: "status", "aria-busy": true, "data-testid": "idea-loading" } : { "aria-hidden": true })}
  >
    {label ? <span className="sr-only">{label}</span> : null}
    <i /><i /><i /><i />
  </div>
);

interface DocumentStateProps {
  /** "Pitch deck", "Business model canvas", … */
  title: string;
  children: React.ReactNode;
  /** Faint lines where the document will be, while it is being drafted. */
  drafting?: boolean;
}

/** Every document looks like this until it is drafted: its name, one sentence, and what to do. */
export const DocumentState: React.FC<DocumentStateProps> = ({ title, children, drafting = false }) => (
  <section
    className="manifest-document-state"
    data-testid="document-state"
    {...(drafting ? { role: "status", "aria-busy": true } : {})}
  >
    <h3>{title}</h3>
    {children}
    {drafting ? <DocumentLines /> : null}
  </section>
);

/** Drafting usually takes a few minutes; after this long the wait deserves a word. */
const LONG_WAIT_MS = 180_000;

interface DocumentGenerationNoticeProps {
  /** "inline" is one line above a draft that is being updated. */
  layout?: "full" | "inline";
  state: DocumentGenerationState;
  title: string;
}

export const DocumentGenerationNotice: React.FC<DocumentGenerationNoticeProps> = ({
  layout = "full",
  state,
  title,
}) => {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const left = state.startedAt + LONG_WAIT_MS - Date.now();
    setLate(left <= 0);
    if (left <= 0) return undefined;
    const timer = window.setTimeout(() => setLate(true), left);
    return () => window.clearTimeout(timer);
  }, [state.startedAt]);

  if (layout === "inline") {
    return (
      <p className="manifest-document-updating" role="status">
        Updating the {title.charAt(0).toLowerCase() + title.slice(1)}…
      </p>
    );
  }
  return (
    <DocumentState title={title} drafting>
      <p>{late ? "Still drafting. This one is taking longer than usual." : "Drafting from your note. This takes a few minutes."}</p>
    </DocumentState>
  );
};
