import React from "react";
import { Link } from "react-router-dom";
import { StatusIcon } from "features/common-ui/StatusIcon";
import { useMessage } from "../context/MessageContext";

/** The one toast: a neutral card, colour only on the status icon, errors announced at once. */
const MessageBanner = () => {
  const { message, clearMessage } = useMessage();

  if (!message.text) {
    return null;
  }

  return (
    <div
      className="manifest-toast"
      data-tone={message.type}
      role={message.type === "error" ? "alert" : "status"}
      aria-live={message.type === "error" ? "assertive" : "polite"}
    >
      <StatusIcon tone={message.type} className="manifest-toast-icon" />
      <div className="min-w-0 flex-1">
        <p className="manifest-toast-text">{message.text}</p>
        {message.link && (
          <Link to={message.link.url} onClick={clearMessage} className="manifest-toast-link">
            {message.link.label}
            <span aria-hidden="true">→</span>
          </Link>
        )}
      </div>
      <button onClick={clearMessage} className="manifest-toast-close" aria-label="Dismiss" type="button">
        <svg aria-hidden="true" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="m6 6 12 12M18 6 6 18" />
        </svg>
      </button>
    </div>
  );
};

export default MessageBanner;
