import React from "react";
import { FiCheck, FiClock, FiEye, FiLock, FiShield, FiUsers } from "react-icons/fi";

import { BRAND } from "../brand";
import ExploreButton from "./ExploreButton";
import MarketingShell from "./MarketingShell";
import { onSpotlight, vars } from "./marketingUi";

/** What each kind of person can do today, and what is still being built. Keep in step with docs/brand/ANYFOUND_BRAND.md. */
const roles = [
  {
    who: "If you have an idea",
    pain: "“I have an idea, but I don’t know if it’s worth my time, money or energy.”",
    today: [
      "Write the thought in your own words, no company or plan needed",
      "See similar ideas and competitors, each with its source",
      "Get first drafts of a business model, pitch deck, product requirements and patent notes",
      "Keep everything in one place as the idea changes, with versions to go back to",
    ],
    next: "Talking to real people is early: your AI assistant can find prospects and draft outreach you approve.",
  },
  {
    who: "If you have the skills",
    pain: "“I can build things, but finding the right idea and the right people is hard.”",
    today: [
      "Join an idea when its owner invites you, as an editor, commenter or viewer",
      "See its research, drafts and history before you commit",
      "Start a GitHub repository from the idea when it’s time to build",
    ],
    next: "Browsing ideas that are looking for collaborators is on the way.",
  },
  {
    who: "If you back early ideas",
    pain: "“It’s hard to tell which ideas and teams are really making progress.”",
    today: ["Read the thinking behind an idea its owner shares with you, and how it changed over time"],
    next: "Discovery for investors is being built in the open. Nothing on Manifest is an offer to buy or sell securities.",
  },
];

const principles = [
  { icon: FiEye, title: "Evidence over polish", copy: "Sources are shown. AI drafts are labelled as drafts, and a guess is never presented as a finding." },
  { icon: FiCheck, title: "You decide", copy: "Nothing is sent, published or spent without your approval. Stopping is a valid outcome." },
  { icon: FiLock, title: "Private by default", copy: "Ideas stay private until you share them, and you choose who can edit, comment or view." },
  { icon: FiClock, title: "A record, not a pitch", copy: "Each idea keeps its history, so the next person doesn’t start from scratch." },
];

const LearnMorePage: React.FC = () => (
  <MarketingShell>
    <section className="mx-auto max-w-4xl pb-10 pt-20 text-center sm:pt-28">
      <p className="mf-eyebrow mf-fade-up" style={vars({ "--i": -4 })}>How {BRAND.name} works</p>
      <h1 className="mf-display mf-fade-up mt-5 text-[clamp(2.6rem,6.5vw,5rem)] text-balance" style={vars({ "--i": -3 })}>
        {BRAND.philosophy.replace(" to be an innovator.", "")} <span className="mf-gradient-text">to be an innovator.</span>
      </h1>
      <p className="mf-fade-up mf-muted mx-auto mt-7 max-w-2xl text-[1.15rem] leading-8 sm:text-[1.25rem] sm:leading-9" style={vars({ "--i": -1 })}>
        People notice problems and have good ideas all the time. Most never find out if those ideas were worth pursuing, because
        finding out seemed to need the very money, time and expertise they didn’t want to commit yet. {BRAND.name} makes that
        first step small.
      </p>
      <div className="mf-fade-up mt-10 flex justify-center" style={vars({ "--i": 0 })}>
        <ExploreButton placement="how_it_works_hero" />
      </div>
    </section>

    <section aria-labelledby="roles-heading" className="mt-28">
      <div className="mf-reveal mx-auto max-w-3xl text-center">
        <p className="mf-eyebrow">Three ways in</p>
        <h2 id="roles-heading" className="mf-display mt-4 text-[clamp(2.1rem,4.6vw,3.4rem)] text-balance">
          Ideas, skills and capital, finding each other.
        </h2>
        <p className="mf-muted mx-auto mt-5 max-w-xl text-[1.05rem] leading-8">
          Here is what each person can do today, and what is still being built. You can be more than one of them.
        </p>
      </div>

      <div className="mt-16 grid gap-4 lg:grid-cols-3" onPointerMove={onSpotlight}>
        {roles.map((role, i) => (
          <article key={role.who} className="mf-card mf-reveal flex flex-col p-8" style={vars({ "--d": i })}>
            <h3 className="mf-display text-[1.6rem] leading-tight">{role.who}</h3>
            <p className="mf-muted mt-3 text-[0.95rem] italic leading-7">{role.pain}</p>
            <p className="mt-6 text-[0.75rem] font-semibold text-[var(--mf-green)]">Today</p>
            <ul className="mt-3 space-y-2.5 text-[0.92rem] leading-6">
              {role.today.map((item) => (
                <li key={item} className="flex gap-2.5">
                  <FiCheck aria-hidden="true" className="mt-1 h-4 w-4 shrink-0 text-[var(--mf-green)]" />
                  {item}
                </li>
              ))}
            </ul>
            <p className="mt-auto pt-6 text-[0.75rem] font-semibold text-[var(--mf-orange)]">Coming</p>
            <p className="mf-muted mt-2 text-[0.88rem] leading-6">{role.next}</p>
          </article>
        ))}
      </div>
    </section>

    <section aria-labelledby="principles-heading" className="mt-36">
      <div className="mf-reveal mx-auto max-w-3xl text-center">
        <p className="mf-eyebrow">What we hold to</p>
        <h2 id="principles-heading" className="mf-display mt-4 text-[clamp(2.1rem,4.6vw,3.4rem)] text-balance">
          Make innovation observable, not just pitchable.
        </h2>
      </div>
      <div className="mt-16 grid gap-4 sm:grid-cols-2" onPointerMove={onSpotlight}>
        {principles.map(({ icon: Icon, title, copy }, i) => (
          <article key={title} className="mf-card mf-reveal p-8" style={vars({ "--d": i % 2 })}>
            <span className="mf-icon" style={vars({ "--c": "var(--mf-blue)" })} aria-hidden="true">
              <Icon className="h-[1.1rem] w-[1.1rem]" />
            </span>
            <h3 className="mt-5 text-[1.15rem] font-semibold tracking-[-0.022em]">{title}</h3>
            <p className="mf-muted mt-2 text-[0.95rem] leading-7">{copy}</p>
          </article>
        ))}
      </div>
      <p className="mf-reveal mf-muted mx-auto mt-10 flex max-w-2xl items-start justify-center gap-2 text-center text-[0.85rem] leading-6">
        <FiShield aria-hidden="true" className="mt-1 h-4 w-4 shrink-0" />
        An idea’s history shows who contributed what and when. That is recognition, not legal ownership: it doesn’t create
        patent rights, equity or a right to be paid.
      </p>
    </section>

    <section aria-labelledby="founder-heading" className="mf-card mf-reveal mx-auto mt-36 grid max-w-4xl gap-8 p-8 sm:grid-cols-[auto_1fr] sm:p-12">
      <img
        src="https://2.gravatar.com/avatar/1446df28fdb20c2b938269c8ba9eed9f19b5f851a210a597b3e8d6a0b72fa7b2?s=240"
        alt="Mihir Kavishwar"
        className="h-24 w-24 rounded-2xl object-cover shadow-[0_12px_30px_-12px_rgba(0,0,0,0.5)]"
      />
      <div>
        <p className="mf-muted text-[0.8rem] font-semibold">A note from the founder</p>
        <h2 id="founder-heading" className="mf-display mt-2 text-[1.75rem]">Built from real friction.</h2>
        <p className="mf-muted mt-4 text-[1rem] leading-8">
          {BRAND.name} started from a simple frustration: too many good ideas stall between “this could work” and knowing
          whether it does. The mission is {BRAND.mission.charAt(0).toLowerCase() + BRAND.mission.slice(1, -1)}, while being honest
          that doing it still takes work.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <a href="mailto:hello@manifeststartup.com" className="mf-cta mf-cta-quiet !min-h-10 !px-5 text-[0.85rem]">
            hello@manifeststartup.com
          </a>
          <a href="https://www.mihirkavishwar.com" target="_blank" rel="noopener noreferrer" className="mf-cta mf-cta-quiet !min-h-10 !px-5 text-[0.85rem]">
            <FiUsers aria-hidden="true" /> Founder’s site
          </a>
        </div>
      </div>
    </section>

    <section className="mf-reveal pb-28 pt-36 text-center">
      <h2 className="mf-display mx-auto max-w-3xl text-[clamp(2.25rem,5.5vw,4rem)] text-balance">
        {BRAND.tagline.split(". ")[0]}. <span className="mf-gradient-text">{BRAND.tagline.split(". ")[1]}</span>
      </h2>
      <div className="mt-10">
        <ExploreButton placement="how_it_works_footer" />
      </div>
    </section>
  </MarketingShell>
);

export default LearnMorePage;
