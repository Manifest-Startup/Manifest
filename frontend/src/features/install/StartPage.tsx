import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { FiCheck, FiChevronDown, FiCopy, FiKey, FiMonitor, FiTerminal } from "react-icons/fi";

import { trackEvent } from "features/analytics/projectAnalytics";
import { BRAND } from "features/marketing/brand";
import MarketingShell from "features/marketing/components/MarketingShell";
import { onSpotlight, vars } from "features/marketing/components/marketingUi";
import { START_PROMPTS, type StartPrompt } from "./startPrompts";

/** Clipboard API where allowed; a hidden selection where it isn't (older Safari, some webviews). */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the selection copy
  }
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  const ok = typeof document.execCommand === "function" && document.execCommand("copy");
  area.remove();
  return ok;
}

const steps = [
  { title: "Copy a prompt", copy: "Pick the app or the plugin below." },
  { title: "Paste it into your AI", copy: "The assistant or agent you already use." },
  { title: "Approve each step", copy: "It stops for what only you can do, like signing in." },
];

const icons = { app: FiMonitor, plugin: FiTerminal } as const;
const tints = { app: "var(--mf-blue)", plugin: "var(--mf-text)" } as const;

const PromptCard: React.FC<{ item: StartPrompt; index: number }> = ({ item, index }) => {
  const [copied, setCopied] = useState<"idle" | "copied" | "failed">("idle");
  const [open, setOpen] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const Icon = icons[item.id];
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const onCopy = async () => {
    const ok = await copyText(item.prompt);
    setCopied(ok ? "copied" : "failed");
    trackEvent("start_prompt_copied", { prompt: item.id, ok });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied("idle"), 2400);
  };

  return (
    <article
      aria-labelledby={`start-${item.id}`}
      className="mf-card mf-reveal flex min-w-0 flex-col p-6 sm:p-8"
      style={vars({ "--d": index })}
    >
      <div className="flex items-start gap-4">
        <span className="mf-icon shrink-0" style={vars({ "--c": tints[item.id] })} aria-hidden="true">
          <Icon className="h-[1.1rem] w-[1.1rem]" />
        </span>
        <div className="min-w-0">
          <h2 id={`start-${item.id}`} className="text-[1.3rem] font-semibold tracking-[-0.022em]">
            {item.title}
          </h2>
          <p className="mf-muted mt-1 text-[0.95rem] leading-6">{item.summary}</p>
        </div>
      </div>

      <p className="mt-5 flex flex-wrap items-center gap-1.5" aria-label={`Works with ${item.worksWith.join(", ")}`}>
        {item.worksWith.map((name) => (
          <span key={name} className="mf-chip">
            {name}
          </span>
        ))}
      </p>

      <div className="mf-prompt mt-5" data-open={open || undefined}>
        <div className="mf-prompt-bar">
          <span className="mf-prompt-dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <span className="mf-prompt-name">{item.id === "app" ? "set-up-manifest.txt" : "install-manifest-plugin.txt"}</span>
        </div>
        <pre id={`start-${item.id}-text`} className="mf-prompt-text" tabIndex={0} aria-label={`${item.title} prompt`}>
          {item.prompt}
        </pre>
        <button
          type="button"
          className="mf-prompt-more"
          aria-expanded={open}
          aria-controls={`start-${item.id}-text`}
          onClick={() => setOpen((value) => !value)}
        >
          {open ? "Show less" : "Read the whole prompt"}
          <FiChevronDown aria-hidden="true" className={open ? "rotate-180" : undefined} />
        </button>
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-3">
        <button type="button" className="mf-cta" onClick={() => void onCopy()}>
          {copied === "copied" ? <FiCheck aria-hidden="true" /> : <FiCopy aria-hidden="true" />}
          {copied === "copied" ? "Copied" : "Copy prompt"}
        </button>
        <span role="status" className="mf-muted text-sm">
          {copied === "copied"
            ? "Now paste it into your AI."
            : copied === "failed"
              ? "Couldn't copy. Select the prompt and copy it."
              : ""}
        </span>
      </div>

      <ul className="mt-7 grid gap-2.5 border-t border-[var(--mf-border)] pt-6">
        {item.outcomes.map((outcome) => (
          <li key={outcome} className="flex items-center gap-2.5 text-[0.95rem]">
            <FiCheck aria-hidden="true" className="h-4 w-4 shrink-0" style={{ color: "var(--mf-green)" }} />
            {outcome}
          </li>
        ))}
      </ul>
    </article>
  );
};

const StartPage: React.FC = () => (
  <MarketingShell glow="hero">
    <section className="mx-auto max-w-3xl pt-20 text-center sm:pt-28">
      <p className="mf-fade-up mf-eyebrow" style={vars({ "--i": -4 })}>
        Set up with AI
      </p>
      <h1 className="mf-display mf-fade-up mt-5 text-[clamp(2.6rem,6.5vw,4.75rem)] text-balance" style={vars({ "--i": -3 })}>
        Copy one prompt. <span className="mf-gradient-text sm:block">Your AI does the setup.</span>
      </h1>
      <p className="mf-fade-up mf-muted mx-auto mt-6 max-w-xl text-[1.15rem] leading-8" style={vars({ "--i": -2 })}>
        Paste it into the assistant you already use. It sets up {BRAND.name} for you and asks, once, only for what
        you have to do yourself.
      </p>
    </section>

    <ol className="mf-fade-up mx-auto mt-14 grid max-w-4xl gap-3 sm:grid-cols-3" style={vars({ "--i": -1 })}>
      {steps.map(({ title, copy }, i) => (
        <li key={title} className="mf-mini flex items-start gap-3 px-4 py-3.5 text-left">
          <span className="mf-step-number" aria-hidden="true">
            {i + 1}
          </span>
          <span>
            <span className="block text-[0.95rem] font-semibold">{title}</span>
            <span className="mf-muted block text-[0.85rem] leading-5">{copy}</span>
          </span>
        </li>
      ))}
    </ol>

    <section aria-label="Starter prompts" className="mx-auto mt-16 grid max-w-[1080px] gap-4 lg:grid-cols-2" onPointerMove={onSpotlight}>
      {START_PROMPTS.map((item, i) => (
        <PromptCard key={item.id} item={item} index={i} />
      ))}
    </section>

    <section className="mf-reveal mx-auto mb-28 mt-24 max-w-2xl text-center">
      <span className="mf-icon mx-auto" style={vars({ "--c": "var(--mf-green)" })} aria-hidden="true">
        <FiKey className="h-[1.1rem] w-[1.1rem]" />
      </span>
      <h2 className="mf-display mt-6 text-[clamp(1.75rem,3.5vw,2.5rem)]">Your keys never pass through your AI.</h2>
      <p className="mf-muted mx-auto mt-4 max-w-xl text-[1.05rem] leading-7">
        When a step needs a password or your OpenAI key, {BRAND.name} gives your AI a link and you finish it yourself. Your
        ideas stay private until you share them.
      </p>
      <p className="mf-muted mt-6 text-sm">
        Rather do it by hand?{" "}
        <Link className="font-semibold text-[var(--mf-blue)] underline-offset-4 hover:underline" to="/download">
          Get the app
        </Link>{" "}
        or{" "}
        <a
          className="font-semibold text-[var(--mf-blue)] underline-offset-4 hover:underline"
          href="https://github.com/Manifest-Startup/Manifest/blob/main/agent-plugin/README.md#install"
          target="_blank"
          rel="noreferrer"
        >
          read the plugin guide
        </a>
        .
      </p>
    </section>
  </MarketingShell>
);

export default StartPage;
