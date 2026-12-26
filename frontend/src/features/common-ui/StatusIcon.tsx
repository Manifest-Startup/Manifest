import React from "react";
import { AlertIcon, CircleCheckIcon, InfoIcon, WarningIcon, type IconProps } from "features/common-ui/icons";

export type StatusTone = "error" | "success" | "info" | "warning";

const ICONS: Record<StatusTone, React.FC<IconProps>> = {
  error: AlertIcon,
  warning: WarningIcon,
  success: CircleCheckIcon,
  info: InfoIcon,
};

/** The status glyph shared by toasts and inline messages; its colour comes from the tone. */
export const StatusIcon: React.FC<{ tone: StatusTone; className?: string }> = ({ tone, className = "" }) => (
  <span className={`manifest-status-icon shrink-0 ${className}`.trim()} data-tone={tone}>
    {React.createElement(ICONS[tone], { size: "sm" })}
  </span>
);

export default StatusIcon;
