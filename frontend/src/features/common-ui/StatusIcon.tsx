import React from "react";

export type StatusTone = "error" | "success" | "info" | "warning";

const PATHS: Record<StatusTone, string> = {
  error: "M12 9v3.75m0 3.75h.008v.008H12v-.008zm8.25-.75A8.25 8.25 0 113.75 12a8.25 8.25 0 0116.5 0z",
  warning: "M12 9v3.75m0 3.75h.008v.008H12v-.008zm8.25-.75A8.25 8.25 0 113.75 12a8.25 8.25 0 0116.5 0z",
  success: "m9 12.75 2.25 2.25L15 9.75m6 2.25a9 9 0 11-18 0 9 9 0 0118 0z",
  info: "M11.25 11.25 12 11.25v5.25h.75m-.75-9h.008v.008H12V7.5zM21 12a9 9 0 11-18 0 9 9 0 0118 0z",
};

/** The status glyph shared by toasts and inline messages; its colour comes from the tone. */
export const StatusIcon: React.FC<{ tone: StatusTone; className?: string }> = ({ tone, className = "" }) => (
  <svg
    aria-hidden="true"
    className={`manifest-status-icon h-[18px] w-[18px] shrink-0 ${className}`}
    data-tone={tone}
    fill="none"
    viewBox="0 0 24 24"
    stroke="currentColor"
  >
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d={PATHS[tone]} />
  </svg>
);

export default StatusIcon;
