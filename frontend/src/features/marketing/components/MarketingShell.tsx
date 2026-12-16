import React, { useRef } from "react";
import { useLocation } from "react-router-dom";

import { MarketingFooter, MarketingHeader } from "./MarketingChrome";
import { BRAND } from "../brand";
import { useReveal } from "./marketingUi";

interface MarketingShellProps {
  children: React.ReactNode;
  /** "hero" is the full bloom behind a big headline; "soft" is a quieter one for documents and forms. */
  glow?: "hero" | "soft";
  footer?: boolean;
}

/**
 * The frame every public page shares: background, grain, light, the marketing
 * header and footer, and reveal-on-scroll. Pages bring only their content.
 */
const MarketingShell: React.FC<MarketingShellProps> = ({ children, glow = "soft", footer = true }) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();
  useReveal(rootRef, pathname);

  return (
    <div ref={rootRef} className="mf-landing mf-site relative min-h-screen min-h-[100dvh] overflow-x-clip">
      <div className="mf-grain" aria-hidden="true" />
      <div className={`mf-aurora${glow === "soft" ? " mf-aurora-soft" : ""}`} aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
      {glow === "hero" ? <div className="mf-grid-fade" aria-hidden="true" /> : null}

      <div className="relative mx-auto flex min-h-screen min-h-[100dvh] w-full max-w-[1200px] flex-col px-4 sm:px-5">
        <MarketingHeader />
        <main className="flex-1">{children}</main>
        {footer ? (
          <>
            <MarketingFooter />
            <p className="mf-wordmark -mb-[0.12em] text-center" aria-hidden="true">
              {BRAND.name}
            </p>
          </>
        ) : null}
      </div>
    </div>
  );
};

export default MarketingShell;
