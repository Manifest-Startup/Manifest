import React from "react";
import { StatusIcon, type StatusTone } from "features/common-ui/StatusIcon";

type InlineMessageProps = {
  tone: StatusTone;
  children: React.ReactNode;
  className?: string;
  id?: string;
};

/** A message in place, next to what it is about: errors are announced at once, the rest politely.
 *  Status colour sits on the icon (and on error text); the surface stays neutral. */
export const InlineMessage: React.FC<InlineMessageProps> = ({ tone, children, className = "", id }) => (
  <div
    id={id}
    className={`manifest-inline-message ${className}`}
    data-tone={tone}
    role={tone === "error" ? "alert" : "status"}
  >
    <StatusIcon tone={tone} />
    <div className="min-w-0 flex-1">{children}</div>
  </div>
);

export default InlineMessage;
