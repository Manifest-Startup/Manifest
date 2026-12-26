import React from "react";

import { AI_KEY_WHY, AiKeyActions } from "features/ai/AiKeyNeeded";
import Button from "features/common-ui/Button";
import { DocumentState } from "./DocumentGenerationNotice";

/** Whether the person has an OpenAI key: "unknown" while it loads. */
export type AiKeyState = "missing" | "ready" | "unknown";

interface DocumentEmptyStateProps {
  /** "Pitch deck", "Business model canvas", … */
  title: string;
  aiKey: AiKeyState;
  /** Draft the idea's documents now; offered once a key exists and the note has text. */
  onGenerate?: () => void;
  /** Why the last drafting of this one didn't finish. */
  problem?: string | null;
}

/** A document that is not drafted yet: ask for a key, offer Generate, or explain what to do. */
const DocumentEmptyState: React.FC<DocumentEmptyStateProps> = ({ title, aiKey, onGenerate, problem }) => {
  if (aiKey === "missing") {
    return (
      <DocumentState title={title}>
        <p>{AI_KEY_WHY}</p>
        <AiKeyActions />
      </DocumentState>
    );
  }
  if (!onGenerate) {
    return (
      <DocumentState title={title}>
        <p>Write a few sentences in your note first. This is drafted from it.</p>
      </DocumentState>
    );
  }
  return (
    <DocumentState title={title}>
      <p>{problem ? `This one didn't finish. ${problem}` : "Not drafted yet."}</p>
      {aiKey === "ready" ? (
        <Button type="button" onClick={onGenerate}>
          Generate
        </Button>
      ) : null}
    </DocumentState>
  );
};

export default DocumentEmptyState;
