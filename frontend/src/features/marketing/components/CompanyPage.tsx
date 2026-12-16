import React from "react";
import { Link } from "react-router-dom";
import { FiArrowRight, FiCode, FiCompass, FiHeart, FiMail, FiShield } from "react-icons/fi";

import ManifestLogo from "features/common-ui/ManifestLogo";

import { BRAND } from "../brand";
import MarketingShell from "./MarketingShell";
import { GITHUB_URL, onSpotlight, vars } from "./marketingUi";

/**
 * The company page: who anyfound, Inc. is and what it makes. Keep every statement here
 * verifiable (no invented dates, locations, funding or customers); see docs/brand/BRAND_AND_MESSAGING.md.
 */
const beliefs = [
  {
    icon: FiCompass,
    color: "var(--mf-blue)",
    title: "Innovation shouldn’t need a business first",
    copy: "Most good ideas stop at the question “is this worth it?” We build tools that make that question cheap to answer.",
  },
  {
    icon: FiShield,
    color: "var(--mf-green)",
    title: "Honest by design",
    copy: "Sources are shown, drafts are labelled as drafts, and nothing early is sold as finished. Stopping is a good outcome too.",
  },
  {
    icon: FiCode,
    color: "var(--mf-indigo)",
    title: "Open in the open",
    copy: `${BRAND.name} is open source under AGPL-3.0. Anyone can read the code, run it themselves or help build it.`,
  },
  {
    icon: FiHeart,
    color: "var(--mf-purple)",
    title: "Your ideas stay yours",
    copy: "Ideas are private until you share them, AI runs on your own key, and you choose who can see or change anything.",
  },
];

const CompanyPage: React.FC = () => (
  <MarketingShell>
    <section className="mx-auto max-w-4xl pb-6 pt-20 text-center sm:pt-28">
      <p className="mf-eyebrow mf-fade-up" style={vars({ "--i": -4 })}>The company</p>
      <h1 className="mf-display mf-fade-up mt-5 text-[clamp(2.75rem,7vw,5.25rem)]" style={vars({ "--i": -3 })}>
        {BRAND.companyLegal}
      </h1>
      <p className="mf-fade-up mf-muted mx-auto mt-7 max-w-2xl text-[1.15rem] leading-8 sm:text-[1.3rem] sm:leading-9" style={vars({ "--i": -2 })}>
        {BRAND.company} is the parent company of {BRAND.name}. We exist to make bringing an idea to life{" "}
        <span className="mf-gradient-text font-semibold">almost as easy as having one.</span>
      </p>
    </section>

    <section aria-labelledby="mission-heading" className="mf-reveal mx-auto mt-24 max-w-5xl">
      <div className="mf-card grid gap-10 p-8 sm:p-12 md:grid-cols-2" onPointerMove={onSpotlight}>
        <div>
          <p className="mf-muted text-[0.8rem] font-semibold">Our mission</p>
          <h2 id="mission-heading" className="mf-display mt-3 text-[clamp(1.75rem,3.4vw,2.5rem)] leading-tight text-balance">
            {BRAND.mission}
          </h2>
        </div>
        <div className="md:border-l md:border-[var(--mf-border)] md:pl-10">
          <p className="mf-muted text-[0.8rem] font-semibold">What we believe</p>
          <p className="mt-3 text-[1.25rem] font-semibold leading-snug tracking-[-0.02em]">{BRAND.philosophy}</p>
          <p className="mf-muted mt-4 text-[0.98rem] leading-7">
            People notice problems and imagine better ways every day. Very few of those ideas are ever explored, not because they
            were bad, but because finding out seemed to need money, time and expertise nobody should have to commit up front.
          </p>
        </div>
      </div>
    </section>

    <section aria-labelledby="product-heading" className="mx-auto mt-32 max-w-5xl">
      <div className="mf-reveal text-center">
        <p className="mf-eyebrow">What we make</p>
        <h2 id="product-heading" className="mf-display mt-4 text-[clamp(2.1rem,4.6vw,3.4rem)] text-balance">
          {BRAND.name}.
        </h2>
      </div>
      <div className="mf-card mf-reveal mt-12 flex flex-col items-center gap-8 p-8 text-center sm:flex-row sm:p-12 sm:text-left" onPointerMove={onSpotlight}>
        <div className="mf-app-icon shrink-0 overflow-hidden">
          <ManifestLogo size={96} />
        </div>
        <div className="flex-1">
          <p className="text-[1.35rem] font-semibold tracking-[-0.022em]">{BRAND.tagline}</p>
          <p className="mf-muted mt-3 text-[1rem] leading-7">
            {BRAND.name} helps you explore an idea before you commit to it: see what already exists, get first drafts of how it
            could work, bring in the right people and decide what to do next. It’s free, open source and runs on the web, as an
            app on your computer and from the AI assistant you already use.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3 sm:justify-start">
            <Link to="/learn-more" className="mf-cta !min-h-11 !px-5 text-[0.9rem]">
              How {BRAND.name} works <FiArrowRight aria-hidden="true" />
            </Link>
            <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer" className="mf-cta mf-cta-quiet !min-h-11 !px-5 text-[0.9rem]">
              <FiCode aria-hidden="true" /> Source code
            </a>
          </div>
        </div>
      </div>
    </section>

    <section aria-labelledby="beliefs-heading" className="mt-32">
      <div className="mf-reveal mx-auto max-w-3xl text-center">
        <p className="mf-eyebrow">How we work</p>
        <h2 id="beliefs-heading" className="mf-display mt-4 text-[clamp(2.1rem,4.6vw,3.4rem)] text-balance">
          Four things we don’t compromise on.
        </h2>
      </div>
      <div className="mt-14 grid gap-4 sm:grid-cols-2" onPointerMove={onSpotlight}>
        {beliefs.map(({ icon: Icon, color, title, copy }, i) => (
          <article key={title} className="mf-card mf-reveal p-8" style={vars({ "--d": i % 2 })}>
            <span className="mf-icon" style={vars({ "--c": color })} aria-hidden="true">
              <Icon className="h-[1.1rem] w-[1.1rem]" />
            </span>
            <h3 className="mt-5 text-[1.15rem] font-semibold tracking-[-0.022em]">{title}</h3>
            <p className="mf-muted mt-2 text-[0.95rem] leading-7">{copy}</p>
          </article>
        ))}
      </div>
    </section>

    <section aria-labelledby="people-heading" className="mf-card mf-reveal mx-auto mt-32 grid max-w-4xl gap-8 p-8 sm:grid-cols-[auto_1fr] sm:p-12">
      <img
        src="https://2.gravatar.com/avatar/1446df28fdb20c2b938269c8ba9eed9f19b5f851a210a597b3e8d6a0b72fa7b2?s=240"
        alt="Mihir Kavishwar"
        className="h-24 w-24 rounded-2xl object-cover shadow-[0_12px_30px_-12px_rgba(0,0,0,0.5)]"
      />
      <div>
        <p className="mf-muted text-[0.8rem] font-semibold">Founder</p>
        <h2 id="people-heading" className="mf-display mt-2 text-[1.75rem]">Mihir Kavishwar</h2>
        <p className="mf-muted mt-4 text-[1rem] leading-8">
          Mihir founded {BRAND.company} after watching too many good ideas stall between “this could work” and knowing whether it
          does. {BRAND.name} is built in the open, and contributions are welcome.
        </p>
        <a href="https://www.mihirkavishwar.com" target="_blank" rel="noopener noreferrer" className="mf-cta mf-cta-quiet mt-6 !min-h-10 !px-5 text-[0.85rem]">
          mihirkavishwar.com
        </a>
      </div>
    </section>

    <section aria-labelledby="contact-heading" className="mf-reveal pb-28 pt-32 text-center">
      <h2 id="contact-heading" className="mf-display mx-auto max-w-3xl text-[clamp(2.1rem,5vw,3.5rem)]">
        Talk to <span className="mf-gradient-text">{BRAND.company}.</span>
      </h2>
      <p className="mf-muted mx-auto mt-5 max-w-xl text-[1.05rem] leading-8">
        Questions, partnerships or press: we read every message.
      </p>
      <div className="mt-9 flex flex-wrap justify-center gap-3">
        <a href="mailto:hello@manifeststartup.com" className="mf-cta">
          <FiMail aria-hidden="true" /> hello@manifeststartup.com
        </a>
        <Link to="/contact" className="mf-cta mf-cta-quiet">
          Other ways to reach us
        </Link>
      </div>
    </section>
  </MarketingShell>
);

export default CompanyPage;
