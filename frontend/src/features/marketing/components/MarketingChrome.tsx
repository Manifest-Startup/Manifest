import React from "react";
import { useReactiveVar } from "@apollo/client/react";
import { Link, useNavigate } from "react-router-dom";

import Button from "features/common-ui/Button";
import ManifestLogo from "features/common-ui/ManifestLogo";
import { userVar } from "features/core/apollo/localState";

/** The public pages' own header and footer (home, download): one look for the marketing site. */
export const MarketingHeader: React.FC = () => {
  const navigate = useNavigate();
  const { isLoggedIn } = useReactiveVar(userVar);
  return (
    <header className="flex items-center justify-between border-b border-stone200/80 py-5 dark:border-neutral700/70">
      <Link to="/" className="flex items-center gap-3" aria-label="Manifest home">
        <ManifestLogo size={40} />
        <span className="text-base font-bold tracking-[-0.02em]">Manifest</span>
      </Link>

      <div className="flex items-center gap-3">
        <nav aria-label="Primary" className="hidden items-center gap-5 text-sm font-medium text-neutral600 md:flex dark:text-gray300">
          <Link className="hover:text-neutral900 dark:hover:text-white" to="/learn-more">How it works</Link>
          <a className="hover:text-neutral900 dark:hover:text-white" href="/pricing">Pricing</a>
          <Link className="hover:text-neutral900 dark:hover:text-white" to="/download">Download</Link>
          <Link className="hover:text-neutral900 dark:hover:text-white" to="/docs">Docs</Link>
        </nav>
        <a
          href="https://github.com/Manifest-Startup/Manifest"
          target="_blank"
          rel="noreferrer"
          className="hidden items-center gap-2 rounded-full border border-stone200 px-3 py-1.5 text-[0.68rem] font-bold uppercase tracking-[0.12em] text-neutral600 hover:text-neutral900 sm:inline-flex dark:border-neutral700 dark:text-gray300 dark:hover:text-white"
        >
          Free · Open source
        </a>
        <Button variant="ghost" onClick={() => navigate(isLoggedIn ? "/ideas" : "/login")}>
          {isLoggedIn ? "Workspace" : "Sign in"}
        </Button>
      </div>
    </header>
  );
};

export const MarketingFooter: React.FC = () => (
  <footer className="flex flex-col gap-3 border-t border-stone200/80 py-5 text-xs text-gray500 dark:border-neutral700/70 dark:text-gray400 sm:flex-row sm:items-center sm:justify-between">
    <p>Manifest · Open source under AGPL-3.0</p>
    <nav aria-label="Footer" className="flex flex-wrap gap-4">
      <Link className="hover:text-neutral900 dark:hover:text-white" to="/about">About</Link>
      <Link className="hover:text-neutral900 dark:hover:text-white" to="/download">Download</Link>
      <a className="hover:text-neutral900 dark:hover:text-white" href="/pricing">Pricing</a>
      <Link className="hover:text-neutral900 dark:hover:text-white" to="/docs">Docs</Link>
      <Link className="hover:text-neutral900 dark:hover:text-white" to="/contact">Contact</Link>
      <Link className="hover:text-neutral900 dark:hover:text-white" to="/docs/api">API docs</Link>
      <a className="hover:text-neutral900 dark:hover:text-white" href="https://github.com/Manifest-Startup/Manifest" target="_blank" rel="noreferrer">GitHub</a>
      <Link className="hover:text-neutral900 dark:hover:text-white" to="/legal/privacy">Privacy</Link>
      <Link className="hover:text-neutral900 dark:hover:text-white" to="/legal/terms">Terms</Link>
    </nav>
  </footer>
);
