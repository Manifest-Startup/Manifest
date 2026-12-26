import React from "react";
import { Link, useLocation } from "react-router-dom";
import { useReactiveVar } from "@apollo/client/react";

import { openMediaSignInUrl } from "features/auth/openMediaSignIn";
import { userVar } from "features/core/apollo/localState";
import { AI_KEY_SETTINGS_PATH } from "./aiKeyRequired";

export const AI_KEY_WHY = 
  "Manifest drafts with Claude Code or Codex on your computer, with no key, or with your own OpenAI key.";

interface AiKeyNeededProps {
  /** What the key unlocks here, e.g. "Add your OpenAI key to draft the Pitch Deck". */
  heading: string;
  /** Called when the person follows a link (e.g. to close the ⌘K panel). */
  onNavigate?: () => void;
  className?: string;
}

/**
 * The one "add your OpenAI key" card (document empty states, ⌘K Ask). Guests can add a key
 * too: it moves with their workspace when they continue with Open Media, so they also get that
 * link instead of "Get a key from OpenAI".
 */
const AiKeyNeeded: React.FC<AiKeyNeededProps> = ({ heading, onNavigate, className = "" }) => {
  const { isGuest } = useReactiveVar(userVar);
  const location = useLocation();

  return (
    <section
      className={`rounded-xl border border-stone-200 bg-white p-5 text-left dark:border-neutral700 dark:bg-neutral900 ${className}`}
      data-testid="ai-key-needed"
    >
      <h3 className="text-base font-semibold text-neutral900 dark:text-white">{heading}</h3>
      <p className="mt-1 text-sm leading-6 text-stone-600 dark:text-gray300">{AI_KEY_WHY}</p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Link
          className="manifest-control manifest-control-primary shrink-0"
          to={AI_KEY_SETTINGS_PATH}
          onClick={onNavigate}
        >
          Add your OpenAI key
        </Link>
        {isGuest ? (
          // A full-page navigation: the sign-in callback merges this guest workspace (and its key).
          <a
            className="text-sm underline text-stone-600 dark:text-gray300"
            href={openMediaSignInUrl(`${location.pathname}${location.search}`)}
            data-testid="ai-key-needed-continue"
          >
            Continue with Open Media to keep it
          </a>
        ) : (
          <a
            className="text-sm underline text-stone-600 dark:text-gray300"
            href="https://platform.openai.com/api-keys"
            target="_blank"
            rel="noreferrer"
          >
            Get a key from OpenAI
          </a>
        )}
      </div>
    </section>
  );
};

export default AiKeyNeeded;
