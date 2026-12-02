import React from "react";

import AiKeyNeeded from "features/ai/AiKeyNeeded";
import Button from "features/common-ui/Button";

/** Whether the person has an OpenAI key: "unknown" while it loads. */
export type AiKeyState = "missing" | "ready" | "unknown";

interface DocumentEmptyStateProps {
  /** "Pitch Deck", "Business Model Canvas", … */
  title: string;
  fallbackMessage: string;
  aiKey: AiKeyState;
  /** Draft the idea's documents now; offered once a key exists and the note has text. */
  onGenerate?: () => void;
}

/** A document that is not drafted yet: ask for a key, offer Generate, or explain what to do. */
const DocumentEmptyState: React.FC<DocumentEmptyStateProps> = ({ title, fallbackMessage, aiKey, onGenerate }) => {
  if (aiKey === "missing") {
    return <AiKeyNeeded heading={`Add your OpenAI key to draft the ${title}`} />;
  }
  if (aiKey === "ready" && onGenerate) {
    return (
      <section className="flex flex-wrap items-center gap-3" data-testid="document-generate">
        <p className="text-sm text-stone-600 dark:text-gray300">The {title} isn&apos;t drafted yet.</p>
        <Button type="button" onClick={onGenerate}>
          Generate
        </Button>
      </section>
    );
  }
  return <p className="manifest-document-empty">{fallbackMessage}</p>;
};

export default DocumentEmptyState;
