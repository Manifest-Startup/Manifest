import React from "react";
import { useReactiveVar } from "@apollo/client/react";

import { CheckIcon } from "features/common-ui/icons";
import { editorStatusVar, type EditorStatus } from "features/core/apollo/localState";

const LABELS: Record<EditorStatus, string> = {
  idle: "Saved",
  typing: "Edited",
  saving: "Saving…",
  error: "Not saved",
};

/** Whether the note is saved, in one quiet word above it. Only a failure takes colour. */
export const SaveStatus: React.FC = () => {
  const status = useReactiveVar(editorStatusVar);
  return (
    <span className="manifest-save-status" data-status={status} data-testid="idea-save-status" role="status">
      {/* Keyed, so each word fades in. The tick comes last: the words all start in one place. */}
      <span key={status}>
        {LABELS[status]}
        {status === "idle" ? <CheckIcon size="xs" aria-hidden="true" /> : null}
      </span>
    </span>
  );
};
