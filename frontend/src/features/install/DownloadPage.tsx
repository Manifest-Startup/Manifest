import React, { useState } from "react";
import { Link } from "react-router-dom";
import { FiCheck, FiDownload, FiFolder, FiMonitor, FiRefreshCw, FiSmartphone } from "react-icons/fi";

import { trackEvent } from "features/analytics/projectAnalytics";
import ManifestLogo from "features/common-ui/ManifestLogo";
import { BRAND, CTA } from "features/marketing/brand";
import MarketingShell from "features/marketing/components/MarketingShell";
import ProductWindow from "features/marketing/components/ProductWindow";
import { onSpotlight, vars } from "features/marketing/components/marketingUi";
import { IPHONE_BETA_URL, type InstallPlatform, useInstallApp } from "./installApp";

/** What the main button says and, when the browser can’t install in one click, how to do it by hand. */
const primaryFor: Record<InstallPlatform, { label: string; how: string }> = {
  chromium: {
    label: CTA.installApp,
    how: `Click the install icon at the right of the address bar, or open the browser menu and choose Install ${BRAND.name}.`,
  },
  "safari-mac": { label: "Add to Dock", how: "In Safari’s menu bar, choose File → Add to Dock." },
  iphone: { label: "Get the iPhone beta", how: "" },
  android: { label: CTA.installApp, how: "Open Chrome’s ⋮ menu and choose Install app." },
  other: {
    label: CTA.installApp,
    how: "This browser can’t install apps. Open manifeststartup.com in Chrome, Edge or Safari, then install it from there.",
  },
};

const benefits = [
  {
    icon: FiMonitor,
    title: "Opens like an app",
    copy: "From your Dock or taskbar, in its own window, away from a crowd of tabs.",
  },
  {
    icon: FiFolder,
    title: "Your ideas, in your folder",
    copy: "Keep ideas as plain files on your computer or in iCloud Drive, and open them offline. In Chrome, Edge, Arc and Brave.",
  },
  {
    icon: FiRefreshCw,
    title: `Always the newest ${BRAND.name}`,
    copy: `It’s the same ${BRAND.name} as the website, so every improvement reaches it the moment it ships. Nothing to update.`,
  },
];

const platforms = [
  { name: "Mac", note: "Chrome, Edge, Arc, Brave or Safari", icon: FiMonitor },
  { name: "Windows and Linux", note: "Chrome, Edge, Arc or Brave", icon: FiMonitor },
  { name: "iPhone and iPad", note: "Public beta on TestFlight", icon: FiSmartphone, href: IPHONE_BETA_URL, action: "Join the beta" },
  { name: "Android", note: "Chrome", icon: FiSmartphone },
];

const DownloadPage: React.FC = () => {
  const { canPrompt, installed, platform, install } = useInstallApp();
  const [showHow, setShowHow] = useState(false);
  const [done, setDone] = useState(false);
  const primary = primaryFor[platform];

  const onPrimary = async () => {
    if (canPrompt) {
      const outcome = await install();
      trackEvent("app_install_prompted", { outcome, source: "download_page" });
      if (outcome === "accepted") return setDone(true);
      if (outcome === "dismissed") return;
    }
    trackEvent("app_install_prompted", { outcome: "instructions", source: "download_page", platform });
    setShowHow(true);
  };

  return (
    <MarketingShell glow="hero">
      <section className="mx-auto max-w-3xl pt-20 text-center sm:pt-28">
        <div className="mf-app-icon mf-fade-up mx-auto w-fit overflow-hidden" style={vars({ "--i": -4 })}>
          <ManifestLogo size={88} />
        </div>
        <h1 className="mf-display mf-fade-up mt-9 text-[clamp(2.6rem,6.5vw,4.75rem)] text-balance" style={vars({ "--i": -3 })}>
          {installed ? (
            `You’re in the ${BRAND.name} app.`
          ) : (
            <>
              {BRAND.name}, <span className="mf-gradient-text">in its own window.</span>
            </>
          )}
        </h1>
        <p className="mf-fade-up mf-muted mx-auto mt-6 max-w-xl text-[1.15rem] leading-8" style={vars({ "--i": -2 })}>
          {installed
            ? "It updates itself with every release, so there is nothing to download again."
            : `Keep your ideas in your Dock or taskbar. It’s the same ${BRAND.name} as the website, it updates itself, and it’s free.`}
        </p>

        {installed ? null : (
          <div className="mf-fade-up mt-10 flex flex-col items-center gap-4" style={vars({ "--i": -1 })}>
            {platform === "iphone" ? (
              <a
                className="mf-cta"
                href={IPHONE_BETA_URL}
                target="_blank"
                rel="noreferrer"
                onClick={() => trackEvent("app_install_prompted", { outcome: "testflight", source: "download_page" })}
              >
                <FiDownload aria-hidden="true" /> {primary.label}
              </a>
            ) : done ? (
              <p role="status" className="flex items-center gap-2 text-base font-semibold">
                <FiCheck aria-hidden="true" /> Installed. {BRAND.name} is in your apps.
              </p>
            ) : (
              <button type="button" className="mf-cta" onClick={() => void onPrimary()}>
                <FiDownload aria-hidden="true" /> {primary.label}
              </button>
            )}
            {showHow && primary.how ? (
              <p role="status" className="mf-mini max-w-md px-4 py-3 text-sm leading-6">
                {primary.how}
              </p>
            ) : null}
            <p className="mf-muted text-sm">
              Free · Open source ·{" "}
              <Link className="underline-offset-4 hover:underline" to="/">
                or use it in your browser
              </Link>
            </p>
          </div>
        )}
      </section>

      <section aria-hidden="true" className="mf-tilt-in relative mx-auto mt-20 max-w-[1080px]">
        <div className="mf-window-glow" />
        <div className="mf-scroll-tilt relative">
          <ProductWindow />
        </div>
      </section>

      <section aria-label={`Why install ${BRAND.name}`} className="mt-32 grid gap-4 md:grid-cols-3" onPointerMove={onSpotlight}>
        {benefits.map(({ icon: Icon, title, copy }, i) => (
          <article key={title} className="mf-card mf-reveal p-8" style={vars({ "--d": i })}>
            <span className="mf-icon" style={vars({ "--c": "var(--mf-blue)" })} aria-hidden="true">
              <Icon className="h-[1.1rem] w-[1.1rem]" />
            </span>
            <h2 className="mt-5 text-[1.15rem] font-semibold tracking-[-0.022em]">{title}</h2>
            <p className="mf-muted mt-2 text-[0.95rem] leading-7">{copy}</p>
          </article>
        ))}
      </section>

      <section aria-labelledby="platforms" className="mf-reveal mx-auto mb-28 mt-32 max-w-5xl">
        <h2 id="platforms" className="mf-display text-center text-[clamp(1.75rem,3.5vw,2.5rem)]">
          Works on every computer and phone.
        </h2>
        <div className="mt-10 grid grid-cols-2 gap-3 lg:grid-cols-4" onPointerMove={onSpotlight}>
          {platforms.map(({ name, note, icon: Icon, href, action }) => (
            <div key={name} className="mf-card flex flex-col !rounded-xl p-5">
              <Icon aria-hidden="true" className="mf-muted h-5 w-5" />
              <p className="mt-4 text-[0.95rem] font-semibold">{name}</p>
              <p className="mf-muted mt-1 text-[0.8rem] leading-5">{note}</p>
              {href ? (
                <a className="manifest-hit-area mt-4 self-start text-[0.8rem] font-semibold text-[var(--mf-blue)] underline-offset-4 hover:underline" href={href} target="_blank" rel="noreferrer">
                  {action} →
                </a>
              ) : null}
            </div>
          ))}
        </div>
      </section>
    </MarketingShell>
  );
};

export default DownloadPage;
