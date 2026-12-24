import React, { ReactNode, RefObject, useId } from "react";
import { createPortal } from "react-dom";
import { useDialog } from "./hooks/useDialog";

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  /** One line under the title. */
  description?: ReactNode;
  children: ReactNode;
  /** Narrow (34rem) by default; "wide" is 44rem. */
  size?: "compact" | "wide";
  initialFocus?: RefObject<HTMLElement | null>;
  className?: string;
  testId?: string;
}

/** The one modal dialog: backdrop, header with a close button, scrolling body (useDialog). */
export const Dialog: React.FC<DialogProps> = ({
  open,
  onClose,
  title,
  description,
  children,
  size = "compact",
  initialFocus,
  className = "",
  testId,
}) => {
  const ref = useDialog<HTMLDivElement>(open, onClose, initialFocus);
  const titleId = useId();
  const descriptionId = useId();
  if (!open) return null;
  // On the body, so a sticky or layered parent can never cover part of it.
  return createPortal(
    <div className="manifest-modal-backdrop" role="presentation" onClick={onClose}>
      <div
        ref={ref}
        className={`manifest-modal ${size === "compact" ? "manifest-modal-compact" : ""} ${className}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
        data-testid={testId}
      >
        <div className="manifest-modal-header">
          <div className="min-w-0">
            <h2 id={titleId} className="text-lg font-semibold text-theme-primary">
              {title}
            </h2>
            {description ? (
              <p id={descriptionId} className="mt-1 text-sm text-theme-secondary">
                {description}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="manifest-control manifest-control-ghost -mr-2 -mt-1 w-11 px-0"
            data-testid={testId ? `${testId}-close` : undefined}
          >
            <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="manifest-modal-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
};

export default Dialog;
