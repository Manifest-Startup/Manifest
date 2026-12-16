import React, { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { useReactiveVar } from "@apollo/client/react";

import { userVar } from "features/core/apollo/localState";
import { openMediaSignInUrl } from "features/auth/openMediaSignIn";
import { useMessage } from "features/notifications/context/MessageContext";

const GUEST_NUDGE_MS = 8 * 60 * 1000;

/**
 * Dismissible banner + light nudges for try-before-signup guests.
 */
const GuestSessionBanner: React.FC = () => {
  const { isLoggedIn, isGuest } = useReactiveVar(userVar);
  const location = useLocation();
  const { setMessage } = useMessage();
  const [dismissed, setDismissed] = useState(false);
  const timeNudgeSent = useRef(false);

  const show = Boolean(isLoggedIn && isGuest && !dismissed);

  // No "Leave site?" here: the guest workspace is saved on the server and the session
  // survives reloads, so leaving loses nothing. Editors warn about their own unsaved edits.

  useEffect(() => {
    if (!show || timeNudgeSent.current) {
      return undefined;
    }
    const t = window.setTimeout(() => {
      if (timeNudgeSent.current) {
        return;
      }
      timeNudgeSent.current = true;
      setMessage("Continue with Open Media to keep this workspace permanently.", "info");
    }, GUEST_NUDGE_MS);
    return () => window.clearTimeout(t);
  }, [setMessage, show]);

  if (!show) {
    return null;
  }

  // Pages with their own "Continue with Open Media" prompt keep a single call to action.
  const pageHasOwnPrompt = location.pathname.startsWith("/messages");

  return (
    <div className="border-b border-theme-primary bg-theme-secondary px-4 py-2 text-sm text-theme-primary" role="status">
      <div className="mx-auto flex max-w-[1200px] flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="leading-6">
          You&apos;re trying Manifest without an account; your work is saved for this browser session. Continue with
          Open Media to keep it and to publish and message people.
        </p>
        <div className="flex shrink-0 items-center gap-2">
          {pageHasOwnPrompt ? null : (
            /* A full-page navigation: the sign-in callback merges this guest workspace into the account. */
            <a
              href={openMediaSignInUrl(`${location.pathname}${location.search}`)}
              data-testid="guest-continue-with-open-media"
              className="manifest-control manifest-control-primary"
            >
              Continue with Open Media
            </a>
          )}
          <button
            type="button"
            onClick={() => setDismissed(true)}
            className="manifest-control manifest-control-ghost"
          >
            Dismiss
          </button>
        </div>
      </div>
    </div>
  );
};

export default GuestSessionBanner;
