import React from "react";

type LoadingStateProps = {
  /** What is loading, as a sentence fragment ending in "…": "Loading your inbox…". */
  label: string;
  /** inline: one line in flow. block: centred in its panel. page: centred in the page. */
  variant?: "inline" | "block" | "page";
  /** Show the label only to screen readers (when a skeleton already shows the shape). */
  visuallyHidden?: boolean;
  className?: string;
};

/** The one loading indicator: a quiet spinner and a specific label, announced politely.
 *  Block and page variants appear after a short delay, so fast loads never flash. */
export const LoadingState: React.FC<LoadingStateProps> = ({
  label,
  variant = "inline",
  visuallyHidden = false,
  className = "",
}) => {
  if (visuallyHidden) {
    return (
      <p role="status" className="sr-only">
        {label}
      </p>
    );
  }
  return (
    <div role="status" className={`manifest-loading ${className}`} data-variant={variant}>
      <span className="manifest-spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
};

export default LoadingState;
