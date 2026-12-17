import React, { useEffect, useState } from "react";
import { useReactiveVar } from "@apollo/client/react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { FiGithub } from "react-icons/fi";

import Button from "features/common-ui/Button";
import ManifestLogo from "features/common-ui/ManifestLogo";
import { userVar } from "features/core/apollo/localState";

import { BRAND, CTA } from "../brand";
import { GITHUB_URL } from "./marketingUi";

const navLink = "manifest-hit-area mf-nav-link rounded-full px-3 py-1.5 text-neutral600 hover:bg-black/[0.04] hover:text-neutral900 dark:text-gray300 dark:hover:bg-white/[0.06] dark:hover:text-white";

const primaryNav = [
  { label: "How it works", to: "/learn-more" },
  { label: "Pricing", to: "/pricing", external: true },
  { label: "Download", to: "/download" },
  { label: "Set up with AI", to: "/start" },
  { label: "Docs", to: "/docs" },
];

/** The public pages' own header and footer: one look for the whole public site. */
export const MarketingHeader: React.FC = () => {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { isLoggedIn } = useReactiveVar(userVar);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    // The app shell scrolls an inner container, not the window: listen to every scroller.
    const onScroll = (event?: Event) => {
      const target = event?.target;
      const y = target instanceof Element ? target.scrollTop : window.scrollY;
      setScrolled(y > 8);
    };
    onScroll();
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => document.removeEventListener("scroll", onScroll, { capture: true });
  }, []);
  return (
    <header className="sticky top-0 z-40 flex h-14 items-center justify-between">
      {/* Full-bleed bar behind the 1200px column: clear at the top, frosted once the page scrolls. */}
      <div
        aria-hidden="true"
        data-scrolled={scrolled}
        className="mf-navbar absolute inset-y-0 left-1/2 -z-10 w-screen -translate-x-1/2"
      />
      <Link to="/" className="flex items-center gap-2" aria-label={`${BRAND.name} home`}>
        <ManifestLogo size={26} />
        <span className="text-[1.05rem] font-semibold tracking-[-0.035em]">{BRAND.name}</span>
      </Link>

      <nav aria-label="Primary" className="hidden items-center gap-1 text-[0.82rem] font-medium md:flex">
        {primaryNav.map((item) => {
          const current = pathname === item.to || (item.to === "/docs" && pathname.startsWith("/docs"));
          return item.external ? (
            <a key={item.to} className={navLink} href={item.to}>{item.label}</a>
          ) : (
            <Link key={item.to} className={navLink} to={item.to} aria-current={current ? "page" : undefined}>
              {item.label}
            </Link>
          );
        })}
      </nav>

      <div className="flex items-center gap-2">
        <a
          href={GITHUB_URL}
          target="_blank"
          rel="noreferrer"
          aria-label="Free and open source on GitHub"
          className="manifest-hit-area hidden items-center gap-1.5 rounded-full px-3 py-1.5 text-[0.82rem] font-medium text-neutral600 hover:bg-black/[0.04] hover:text-neutral900 sm:inline-flex dark:text-gray300 dark:hover:bg-white/[0.06] dark:hover:text-white"
        >
          <FiGithub aria-hidden="true" className="h-4 w-4" />
          Open source
        </a>
        {pathname === "/login" ? null : (
          <Button
            variant="primary"
            className="manifest-hit-area !min-h-0 rounded-full !px-3.5 !py-1 text-[0.8rem]"
            onClick={() => navigate(isLoggedIn ? "/ideas" : "/login")}
          >
            {isLoggedIn ? "Your ideas" : CTA.signIn}
          </Button>
        )}
      </div>
    </header>
  );
};

const footerColumns: { title: string; links: { label: string; to: string; external?: boolean }[] }[] = [
  {
    title: "Product",
    links: [
      { label: "How it works", to: "/learn-more" },
      { label: "Pricing", to: "/pricing", external: true },
      { label: "Download", to: "/download" },
      { label: "Set up with AI", to: "/start" },
    ],
  },
  {
    title: "Developers",
    links: [
      { label: "Docs", to: "/docs" },
      { label: "API docs", to: "/docs/api" },
      { label: "GitHub", to: GITHUB_URL, external: true },
    ],
  },
  {
    title: "Company",
    links: [
      { label: BRAND.companyLegal, to: "/company" },
      { label: `About ${BRAND.name}`, to: "/about" },
      { label: "Contact", to: "/contact" },
      { label: "Privacy", to: "/legal/privacy" },
      { label: "Terms", to: "/legal/terms" },
    ],
  },
];

export const MarketingFooter: React.FC = () => (
  <footer className="border-t border-[var(--mf-border,var(--border-primary))] py-12 text-sm">
    <div className="grid gap-10 sm:grid-cols-[1.4fr_repeat(3,1fr)]">
      <div>
        <Link to="/" className="flex items-center gap-2" aria-label={`${BRAND.name} home`}>
          <ManifestLogo size={26} />
          <span className="font-semibold tracking-[-0.035em]">{BRAND.name}</span>
        </Link>
        <p className="mt-3 max-w-xs text-[0.82rem] leading-6 text-gray500 dark:text-gray400">{BRAND.tagline}</p>
      </div>
      {footerColumns.map((column) => (
        <nav key={column.title} aria-label={column.title}>
          <p className="text-[0.75rem] font-semibold text-neutral900 dark:text-white">{column.title}</p>
          <ul className="mt-3 space-y-2.5 text-[0.82rem]">
            {column.links.map((link) => (
              <li key={link.label}>
                {link.external ? (
                  <a
                    className="text-gray500 hover:text-neutral900 dark:text-gray400 dark:hover:text-white"
                    href={link.to}
                    {...(link.to.startsWith("http") ? { target: "_blank", rel: "noreferrer" } : {})}
                  >
                    {link.label}
                  </a>
                ) : (
                  <Link className="text-gray500 hover:text-neutral900 dark:text-gray400 dark:hover:text-white" to={link.to}>
                    {link.label}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </nav>
      ))}
    </div>
    <p className="mt-10 text-[0.75rem] text-gray400">© {new Date().getFullYear()} {BRAND.companyLegal}, the parent company of {BRAND.name}. Open source under AGPL-3.0. {BRAND.legalNote}</p>
  </footer>
);
