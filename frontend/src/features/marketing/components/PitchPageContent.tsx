import React from "react";
import { useReactiveVar } from "@apollo/client/react";
import { useNavigate } from "react-router-dom";
import {
  FiArrowRight,
  FiBookOpen,
  FiCompass,
  FiDownload,
  FiGithub,
  FiKey,
  FiLayers,
  FiLock,
  FiRefreshCw,
  FiSearch,
  FiUsers,
  FiZap,
} from "react-icons/fi";

import { useStartGuestSession } from "features/auth/hooks/useStartGuestSession";
import { trackEvent } from "features/analytics/projectAnalytics";
import Button from "features/common-ui/Button";
import ManifestLogo from "features/common-ui/ManifestLogo";
import { userVar } from "features/core/apollo/localState";
import { useInstallApp } from "features/install/installApp";

import { BRAND, CTA, PERSONAS } from "../brand";
import MarketingShell from "./MarketingShell";
import ProductWindow from "./ProductWindow";
import { GITHUB_URL, onSpotlight, vars } from "./marketingUi";

/** The journey is a direction, not a checklist: people stop wherever it makes sense. */
const journey: { icon: React.ComponentType<{ className?: string }>; title: string; copy: string; early?: boolean }[] = [
  { icon: FiZap, title: "Thought", copy: "Write it the way it came to you. No company, plan or pitch needed." },
  { icon: FiSearch, title: "Discovery", copy: "See what already exists and where the gaps are." },
  { icon: FiBookOpen, title: "Research", copy: "Draft who it's for, how it could work and what it would take, for you to question." },
  { icon: FiCompass, title: "Talk to people", copy: "Find people who might need it and draft outreach that only goes out when you approve.", early: true },
  { icon: FiUsers, title: "Collaborate", copy: "Invite people with the skills you're missing, as editors, commenters or viewers." },
  { icon: FiLayers, title: "Build", copy: "Start a GitHub repository from the idea when it's ready to become something real." },
];

const outcomes = [
  "It already exists",
  "An unmet need",
  "A sharper idea",
  "A small experiment",
  "A prototype",
  "The right collaborators",
  "Someone else builds it",
  "A product",
  "A company",
  "A good reason to stop",
];

const agents = ["Claude", "ChatGPT", "Codex", "VS Code", "Cursor", "Gemini"];

const PersonaCard: React.FC<{ persona: (typeof PERSONAS)[number]; d: number }> = ({ persona, d }) => (
  <article className="mf-card mf-reveal flex flex-col p-8" style={vars({ "--d": d })}>
    <p className="mf-muted text-[0.95rem] font-medium">{persona.prompt}</p>
    <h3 className="mf-display mt-2 text-[1.75rem] leading-tight">{persona.title}</h3>
    <p className="mf-muted mt-4 text-[0.95rem] leading-7">{persona.copy}</p>
    {persona.status === "early" ? (
      <span className="mt-6 w-fit rounded-full px-2.5 py-1 text-[0.7rem] font-semibold text-[var(--mf-orange)] shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--mf-orange)_35%,transparent)]">
        Early: being built in the open
      </span>
    ) : null}
  </article>
);

const Feature: React.FC<{ icon: React.ComponentType<{ className?: string }>; color: string; title: string; copy: string; className?: string; d?: number }> = ({
  icon: Icon,
  color,
  title,
  copy,
  className = "",
  d = 0,
}) => (
  <article className={`mf-card mf-reveal p-7 sm:p-8 ${className}`} style={vars({ "--d": d })}>
    <span className="mf-icon" style={vars({ "--c": `var(${color})` })} aria-hidden="true">
      <Icon className="h-[1.15rem] w-[1.15rem]" />
    </span>
    <h3 className="mt-5 text-[1.15rem] font-semibold tracking-[-0.022em]">{title}</h3>
    <p className="mf-muted mt-2 text-[0.95rem] leading-7">{copy}</p>
  </article>
);

const PitchPageContent = () => {
  const navigate = useNavigate();
  const { isLoggedIn } = useReactiveVar(userVar);
  const { start: startGuest, loading: guestSessionLoading } = useStartGuestSession("landing");
  const { canPrompt, installed, install } = useInstallApp();

  const handleGetApp = async () => {
    trackEvent("landing_cta_clicked", { cta: canPrompt ? "install_app" : "download", authenticated: isLoggedIn });
    if (canPrompt && (await install()) !== "unavailable") return;
    navigate("/download");
  };

  const handleStart = async (placement: "hero" | "footer" = "hero") => {
    trackEvent("landing_cta_clicked", {
      cta: isLoggedIn ? "open_workspace" : "try_free",
      authenticated: isLoggedIn,
      placement,
    });

    if (isLoggedIn) {
      navigate("/ideas");
      return;
    }

    await startGuest();
  };

  return (
    <MarketingShell glow="hero">
      {/* Hero: the invitation, the benefit, one action. */}
      <section className="mx-auto max-w-5xl pb-16 pt-20 text-center sm:pt-28">
        <a href={GITHUB_URL} target="_blank" rel="noreferrer" className="mf-pill mf-fade-up" style={vars({ "--i": -4 })}>
          <span className="rounded-full bg-[var(--mf-text)] px-2 py-0.5 text-[0.68rem] font-semibold text-[var(--mf-bg)]">Free</span>
          Open source on GitHub
          <FiArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
        </a>

        <h1 className="mf-display mt-8 text-[clamp(2.75rem,7.2vw,5.6rem)]">
          {["Start", "with", "a", "thought."].map((word, i) => (
            <React.Fragment key={word}>
              <span className="mf-word" style={vars({ "--i": i })}>{word}</span>{" "}
            </React.Fragment>
          ))}
          <br className="hidden sm:block" />
          <span className="mf-word mf-gradient-text sm:whitespace-nowrap" style={vars({ "--i": 4 })}>See where it takes you.</span>
        </h1>

        <p className="mf-fade-up mf-muted mx-auto mt-7 max-w-[38rem] text-[1.15rem] leading-8 sm:text-[1.3rem] sm:leading-9" style={vars({ "--i": 0 })}>
          Have an idea you haven’t explored yet? See what already exists, understand its potential and find your next step, without committing to starting a business.
        </p>

        <div className="mf-fade-up mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row" style={vars({ "--i": 1 })}>
          <Button variant="primary" className="mf-cta" onClick={() => void handleStart("hero")} disabled={guestSessionLoading}>
            {guestSessionLoading ? "Opening a fresh page…" : isLoggedIn ? CTA.openWorkspace : CTA.exploreGuest}
            {!guestSessionLoading ? <FiArrowRight aria-hidden="true" /> : null}
          </Button>
          <Button variant="secondary" className="mf-cta mf-cta-quiet" onClick={() => navigate("/learn-more")}>
            {CTA.howItWorks}
          </Button>
        </div>

        <p className="mf-fade-up mf-muted mx-auto mt-7 max-w-lg text-[0.78rem] leading-6" style={vars({ "--i": 2 })}>
          Free and open source. AI drafts run on your own OpenAI key, so you control the cost. {BRAND.legalNote}
        </p>
      </section>

      <section aria-label="An example idea in Manifest" className="mf-tilt-in relative mx-auto max-w-[1080px]">
        <div className="mf-window-glow" aria-hidden="true" />
        <div className="mf-scroll-tilt relative">
          <ProductWindow />
        </div>
      </section>

      {/* The problem, said plainly. */}
      <section aria-labelledby="why-heading" className="mx-auto mt-40 max-w-3xl text-center">
        <p className="mf-eyebrow mf-reveal">Why good ideas get shelved</p>
        <h2 id="why-heading" className="mf-display mf-reveal mt-4 text-[clamp(2rem,4.6vw,3.4rem)] text-balance" style={vars({ "--d": 1 })}>
          Finding out if an idea is worth it shouldn’t cost as much as building it.
        </h2>
        <p className="mf-reveal mf-muted mx-auto mt-6 max-w-2xl text-[1.1rem] leading-8" style={vars({ "--d": 2 })}>
          Most ideas aren’t dropped because they’re bad. They’re dropped because finding out takes time, money and know-how that
          it’s reasonable not to spend yet. {BRAND.name} makes the finding-out part small, so you can decide with evidence
          instead of guesswork.
        </p>
      </section>

      {/* The journey and its outcomes. */}
      <section aria-labelledby="journey-heading" className="mt-36">
        <div className="mf-reveal mx-auto max-w-3xl text-center">
          <p className="mf-eyebrow">How it works</p>
          <h2 id="journey-heading" className="mf-display mt-4 text-[clamp(2.25rem,5vw,3.75rem)] text-balance">
            Go as far as the idea deserves.
          </h2>
          <p className="mf-muted mx-auto mt-5 max-w-xl text-[1.05rem] leading-8">
            Each step is optional. Skip ahead, go back, or stop when you know enough.
          </p>
        </div>

        <ol className="mt-16 grid gap-4 sm:grid-cols-2 lg:grid-cols-3" onPointerMove={onSpotlight}>
          {journey.map(({ icon: Icon, title, copy, early }, i) => (
            <li key={title} className="mf-card mf-reveal p-7" style={vars({ "--d": i % 3 })}>
              <div className="flex items-center gap-3">
                <span className="mf-icon" style={vars({ "--c": "var(--mf-blue)" })} aria-hidden="true">
                  <Icon className="h-[1.1rem] w-[1.1rem]" />
                </span>
                <span className="mf-muted text-[0.75rem] font-semibold tabular-nums">{String(i + 1).padStart(2, "0")}</span>
                {early ? (
                  <span className="ml-auto rounded-full px-2 py-0.5 text-[0.68rem] font-semibold text-[var(--mf-orange)] shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--mf-orange)_35%,transparent)]">
                    Early, via your AI assistant
                  </span>
                ) : null}
              </div>
              <h3 className="mt-5 text-[1.15rem] font-semibold tracking-[-0.022em]">{title}</h3>
              <p className="mf-muted mt-2 text-[0.95rem] leading-7">{copy}</p>
            </li>
          ))}
        </ol>

        <div className="mf-reveal mt-16 text-center">
          <p className="text-[1.05rem] font-semibold tracking-[-0.02em]">Every one of these is a good outcome.</p>
          <ul className="mx-auto mt-6 flex max-w-4xl flex-wrap justify-center gap-2.5" aria-label="Possible outcomes">
            {outcomes.map((outcome, i) => (
              <li
                key={outcome}
                className="mf-mini rounded-full px-4 py-2 text-[0.85rem] font-medium"
                style={i === outcomes.length - 1 ? { color: "var(--mf-blue)" } : undefined}
              >
                {outcome}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* The ecosystem. */}
      <section aria-labelledby="people-heading" className="mt-40">
        <div className="mf-reveal mx-auto max-w-3xl text-center">
          <p className="mf-eyebrow">Ideas and the people who can build them</p>
          <h2 id="people-heading" className="mf-display mt-4 text-[clamp(2.25rem,5vw,3.75rem)] text-balance">
            You don’t have to be a founder to be an innovator.
          </h2>
        </div>
        <div className="mt-16 grid gap-4 md:grid-cols-3" onPointerMove={onSpotlight}>
          {PERSONAS.map((persona, i) => (
            <PersonaCard key={persona.id} persona={persona} d={i} />
          ))}
        </div>
        <p className="mf-reveal mf-muted mx-auto mt-10 max-w-2xl text-center text-[1rem] leading-7">
          Every idea keeps its own record: the original thought, the research, the drafts, the decisions and who contributed. Recognition is not ownership.
          <span className="text-[var(--mf-text)]"> Innovation you can follow, not just a pitch.</span>
        </p>
      </section>

      {/* What you can do today. */}
      <section aria-labelledby="today-heading" className="mt-40">
        <div className="mf-reveal mx-auto max-w-3xl text-center">
          <p className="mf-eyebrow">Available today</p>
          <h2 id="today-heading" className="mf-display mt-4 text-[clamp(2.25rem,5vw,3.75rem)] text-balance">
            Less blank page. <span className="text-[var(--mf-text-2)]">More next step.</span>
          </h2>
        </div>
        <div className="mt-16 grid gap-4 md:grid-cols-6" onPointerMove={onSpotlight}>
          <Feature className="md:col-span-3" icon={FiLayers} color="--mf-indigo" title="First drafts, from one thought" copy="Similar ideas and competitors with their sources, a business model canvas, pitch deck, product requirements and patent notes, drafted from your words for you to question and edit." />
          <Feature className="md:col-span-3" d={1} icon={FiRefreshCw} color="--mf-orange" title="One idea, kept in step" copy="Refine the idea and its drafts are redrafted to match, with versions you can go back to." />
          <Feature className="md:col-span-2" icon={FiUsers} color="--mf-green" title="Bring people in" copy="Invite collaborators to an idea and choose whether each can edit, comment or only view." />
          <Feature className="md:col-span-2" d={1} icon={FiKey} color="--mf-blue" title="Your key, your cost" copy="Bring the OpenAI key you already have. OpenAI bills you directly, with no markup from us." />
          <Feature className="md:col-span-2" d={2} icon={FiGithub} color="--mf-text" title="Open source" copy="Read every line, run it yourself, or help build it." />
        </div>
      </section>

      {/* Works with your AI. */}
      <section aria-labelledby="agents-heading" className="mf-reveal mt-36 text-center">
        <h2 id="agents-heading" className="mf-display mx-auto max-w-2xl text-[clamp(1.6rem,3vw,2.25rem)] text-balance">
          Use it from the AI you already use.
        </h2>
        <p className="mf-muted mx-auto mt-3 max-w-xl text-[1rem] leading-7">
          Everything you can do in {BRAND.name}, your assistant can do through its plugin, and it asks before anything that can’t be undone.
        </p>
        <div className="mf-marquee mx-auto mt-8 max-w-3xl overflow-hidden">
          <div className="mf-marquee-track">
            {[0, 1].map((copy) => (
              <ul
                key={copy}
                className="flex shrink-0 items-center"
                aria-hidden={copy === 1 ? true : undefined}
                aria-label={copy === 0 ? "Works with" : undefined}
              >
                {agents.map((agent) => (
                  <li key={agent} className="px-8 text-[1.35rem] font-semibold tracking-[-0.03em] text-[var(--mf-text)] opacity-60">
                    {agent}
                  </li>
                ))}
              </ul>
            ))}
          </div>
        </div>
      </section>

      {/* App */}
      {installed ? null : (
        <section
          aria-labelledby="app-heading"
          className="mf-card mf-reveal mt-40 px-6 py-16 text-center sm:px-12 sm:py-20"
          onPointerMove={onSpotlight}
        >
          <div className="mf-aurora !-top-[420px] !h-[800px] opacity-80" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <div className="relative">
            <div className="mf-app-icon mx-auto w-fit overflow-hidden">
              <ManifestLogo size={88} />
            </div>
            <h2 id="app-heading" className="mf-display mt-8 text-[clamp(2rem,4vw,3rem)]">{BRAND.name}, in its own window.</h2>
            <p className="mf-muted mx-auto mt-4 max-w-lg text-[1.05rem] leading-8">
              Keep your ideas a click away in your Dock or taskbar. Always up to date, and free on Mac, Windows and Linux, with an iPhone beta.
            </p>
            <Button variant="primary" className="mf-cta mt-9" onClick={() => void handleGetApp()}>
              <FiDownload aria-hidden="true" />
              {canPrompt ? CTA.installApp : CTA.getApp}
            </Button>
          </div>
        </section>
      )}

      {/* Closing */}
      <section aria-labelledby="cta-heading" className="mf-reveal pb-28 pt-40 text-center">
        <p className="mf-muted text-[1rem]">{BRAND.mission}</p>
        <h2 id="cta-heading" className="mf-display mx-auto mt-5 max-w-4xl text-[clamp(2.5rem,6.5vw,5rem)] text-balance">
          What have you been <span className="mf-gradient-text">thinking about?</span>
        </h2>
        <Button variant="primary" className="mf-cta mt-10" onClick={() => void handleStart("footer")} disabled={guestSessionLoading}>
          {isLoggedIn ? CTA.openWorkspace : CTA.explore}
          <FiArrowRight aria-hidden="true" />
        </Button>
        <p className="mf-muted mt-5 flex items-center justify-center gap-1.5 text-[0.8rem]">
          <FiLock aria-hidden="true" className="h-3.5 w-3.5" /> Ideas are private until you choose to share them.
        </p>
      </section>
    </MarketingShell>
  );
};

export default PitchPageContent;
