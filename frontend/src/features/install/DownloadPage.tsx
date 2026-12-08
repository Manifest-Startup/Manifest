import React, { useState } from "react";
import { Link } from "react-router-dom";
import { FiCheck, FiDownload, FiFolder, FiMonitor, FiRefreshCw, FiSmartphone } from "react-icons/fi";

import { trackEvent } from "features/analytics/projectAnalytics";
import ManifestLogo from "features/common-ui/ManifestLogo";
import { MarketingFooter, MarketingHeader } from "features/marketing/components/MarketingChrome";
import { IPHONE_BETA_URL, type InstallPlatform, useInstallApp } from "./installApp";

/** What the main button says and, when the browser can't install in one click, how to do it by hand. */
const primaryFor: Record<InstallPlatform, { label: string; how: string }> = {
  chromium: {
    label: "Install Manifest",
    how: "Click the install icon at the right of the address bar, or open the browser menu and choose Install Manifest.",
  },
  "safari-mac": { label: "Add to Dock", how: "In Safari's menu bar, choose File → Add to Dock." },
  iphone: { label: "Get the iPhone beta", how: "" },
  android: { label: "Install Manifest", how: "Open Chrome's ⋮ menu and choose Install app." },
  other: {
    label: "Install Manifest",
    how: "This browser can't install apps. Open manifeststartup.com in Chrome, Edge or Safari, then install it from there.",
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
    title: "Always the newest Manifest",
    copy: "It's the same Manifest as the website, so every improvement reaches it the moment it ships. Nothing to update.",
  },
];

const platforms = [
  { name: "Mac", note: "Chrome, Edge, Arc, Brave or Safari", icon: FiMonitor },
  { name: "Windows and Linux", note: "Chrome, Edge, Arc or Brave", icon: FiMonitor },
  { name: "iPhone and iPad", note: "Public beta on TestFlight", icon: FiSmartphone, href: IPHONE_BETA_URL, action: "Join the beta" },
  { name: "Android", note: "Chrome", icon: FiSmartphone },
];

/** A small picture of the app in its own window, drawn with markup so it follows light and dark. */
const AppWindow: React.FC = () => (
  <div aria-hidden="true" className="mx-auto w-full max-w-3xl overflow-hidden rounded-2xl border border-stone200 bg-white shadow-[0_30px_80px_-30px_rgba(0,0,0,0.35)] dark:border-neutral700 dark:bg-neutral900">
    <div className="flex items-center gap-2 border-b border-stone200 bg-stone50 px-4 py-3 dark:border-neutral700 dark:bg-neutral800">
      <span className="h-3 w-3 rounded-full bg-[#ff5f57]" />
      <span className="h-3 w-3 rounded-full bg-[#febc2e]" />
      <span className="h-3 w-3 rounded-full bg-[#28c840]" />
      <span className="ml-3 flex items-center gap-2 text-xs font-semibold text-neutral600 dark:text-gray300">
        <ManifestLogo size={16} /> Manifest
      </span>
    </div>
    <div className="grid grid-cols-1 text-left sm:grid-cols-[12rem_1fr]">
      <div className="hidden space-y-1 border-r border-stone200 p-3 text-xs sm:block dark:border-neutral700">
        <p className="px-2 pb-1 text-[0.65rem] font-bold uppercase tracking-[0.12em] text-gray500">Ideas</p>
        {["Neighborhood meal exchange", "Repair café app", "Tutor matching"].map((idea, i) => (
          <p
            key={idea}
            className={`truncate rounded-lg px-2 py-1.5 ${i === 0 ? "bg-stone100 font-semibold dark:bg-neutral800" : "text-neutral600 dark:text-gray400"}`}
          >
            {idea}
          </p>
        ))}
      </div>
      <div className="p-4 sm:p-5">
        <p className="text-sm font-bold">Neighborhood meal exchange</p>
        <p className="mt-1 text-xs text-neutral600 dark:text-gray400">Help neighbors share extra home-cooked meals nearby.</p>
        <div className="mt-4 grid grid-cols-3 gap-2">
          {["Market brief", "Business model", "Pitch outline"].map((doc) => (
            <div key={doc} className="rounded-xl border border-stone200 p-2.5 dark:border-neutral700">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-success-50 text-success-600 dark:bg-success-700/20 dark:text-success-500">
                <FiCheck className="h-3 w-3" />
              </span>
              <p className="mt-2 text-[0.7rem] font-semibold sm:text-xs">{doc}</p>
            </div>
          ))}
        </div>
        <div className="mt-3 rounded-xl bg-accent-50/80 px-3 py-2 text-[0.7rem] font-semibold text-accent-800 sm:text-xs dark:bg-accent-900/30 dark:text-accent-100">
          Next: validate demand with 10 local interviews.
        </div>
      </div>
    </div>
  </div>
);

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
    <div className="relative min-h-screen min-h-[100dvh] bg-theme-primary text-theme-primary">
      <div className="mx-auto flex min-h-screen min-h-[100dvh] w-full max-w-[1200px] flex-col px-4 sm:px-5">
        <MarketingHeader />

        <main className="flex-1">
          <section className="mx-auto max-w-2xl pt-14 text-center sm:pt-20">
            <div className="mx-auto w-fit rounded-[22px] shadow-[0_12px_30px_-10px_rgba(0,0,0,0.35)]">
              <ManifestLogo size={72} />
            </div>
            <h1 className="manifest-title mt-7 text-[clamp(2.25rem,5vw,3.5rem)] text-balance">
              {installed ? "You're in the Manifest app." : "Manifest, in its own window."}
            </h1>
            <p className="mx-auto mt-4 max-w-xl text-lg font-medium leading-8 text-neutral600 dark:text-gray300">
              {installed
                ? "It updates itself with every release, so there is nothing to download again."
                : "Put Manifest in your Dock or taskbar. It's the same Manifest as the website, it updates itself, and it's free."}
            </p>

            {installed ? null : (
              <div className="mt-8 flex flex-col items-center gap-3">
                {platform === "iphone" ? (
                  <a
                    className="manifest-control manifest-control-primary min-h-12 px-7 text-base"
                    href={IPHONE_BETA_URL}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => trackEvent("app_install_prompted", { outcome: "testflight", source: "download_page" })}
                  >
                    <FiDownload aria-hidden="true" /> {primary.label}
                  </a>
                ) : done ? (
                  <p role="status" className="flex items-center gap-2 text-base font-semibold">
                    <FiCheck aria-hidden="true" /> Installed. Manifest is in your apps.
                  </p>
                ) : (
                  <button
                    type="button"
                    className="manifest-control manifest-control-primary min-h-12 px-7 text-base"
                    onClick={() => void onPrimary()}
                  >
                    <FiDownload aria-hidden="true" /> {primary.label}
                  </button>
                )}
                {showHow && primary.how ? (
                  <p role="status" className="max-w-md rounded-xl bg-stone100 px-4 py-3 text-sm leading-6 dark:bg-neutral800">
                    {primary.how}
                  </p>
                ) : null}
                <p className="text-sm text-gray500 dark:text-gray400">
                  Free · Open source ·{" "}
                  <Link className="underline-offset-4 hover:underline" to="/">
                    or use it in your browser
                  </Link>
                </p>
              </div>
            )}
          </section>

          <section className="mt-14 sm:mt-16">
            <AppWindow />
          </section>

          <section aria-label="Why install Manifest" className="mx-auto mt-20 grid max-w-5xl gap-10 sm:grid-cols-3">
            {benefits.map(({ icon: Icon, title, copy }) => (
              <div key={title}>
                <Icon aria-hidden="true" className="h-5 w-5 text-accent-600 dark:text-accent-300" />
                <h2 className="mt-3 font-bold">{title}</h2>
                <p className="mt-1.5 text-sm leading-6 text-neutral600 dark:text-gray400">{copy}</p>
              </div>
            ))}
          </section>

          <section aria-labelledby="platforms" className="mx-auto mt-20 max-w-5xl border-t border-stone200/80 pt-10 dark:border-neutral700/70">
            <h2 id="platforms" className="text-center text-sm font-semibold text-gray500 dark:text-gray400">
              Works on every computer and phone
            </h2>
            <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
              {platforms.map(({ name, note, icon: Icon, href, action }) => (
                <div key={name} className="flex flex-col rounded-xl border border-stone200 p-4 dark:border-neutral700">
                  <Icon aria-hidden="true" className="h-4 w-4 text-gray500" />
                  <p className="mt-3 text-sm font-bold">{name}</p>
                  <p className="mt-0.5 text-xs text-neutral600 dark:text-gray400">{note}</p>
                  {href ? (
                    <a className="mt-3 text-xs font-semibold underline-offset-4 hover:underline" href={href} target="_blank" rel="noreferrer">
                      {action} →
                    </a>
                  ) : null}
                </div>
              ))}
            </div>
          </section>
        </main>

        <div className="mt-20">
          <MarketingFooter />
        </div>
      </div>
    </div>
  );
};

export default DownloadPage;
