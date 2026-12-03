import React, { useState } from "react";

import { trackEvent } from "features/analytics/projectAnalytics";
import { IPHONE_BETA_URL, type InstallPlatform, useInstallApp } from "./installApp";

const platforms: { id: InstallPlatform; name: string; steps: string; fallback?: string }[] = [
  {
    id: "chromium",
    name: "Mac, Windows, Linux or Chromebook",
    steps:
      "In Chrome, Edge, Arc or Brave, press Install app on this page, or the install icon at the right of the address bar. Manifest opens in its own window from your Dock, Start menu or taskbar.",
    fallback:
      "Click the install icon at the right of the address bar, or open the browser menu and choose Install Manifest. It opens in its own window from your Dock, Start menu or taskbar.",
  },
  {
    id: "safari-mac",
    name: "Mac with Safari",
    steps: "Open manifeststartup.com in Safari, then choose File → Add to Dock.",
  },
  {
    id: "iphone",
    name: "iPhone and iPad",
    steps: "Join the public beta of the iPhone app on TestFlight. Or, in Safari, tap Share → Add to Home Screen.",
  },
  {
    id: "android",
    name: "Android",
    steps: "In Chrome, press Install app on this page, or open the ⋮ menu and choose Install app.",
    fallback: "In Chrome, open the ⋮ menu and choose Install app (or Add to Home screen).",
  },
];

const reasons = [
  { title: "Its own window", copy: "Opens from your Dock or taskbar, away from your tabs." },
  {
    title: "Your ideas in a folder",
    copy: "In Chrome, Edge, Arc or Brave, keep your ideas as files on your computer or in iCloud Drive. Then it opens even without a connection.",
  },
  {
    title: "Always the newest Manifest",
    copy: "The app is the website in its own window, so every update reaches it the moment it ships. Nothing to download again.",
  },
  { title: "Free and open source", copy: "Same account, same ideas, same features as manifeststartup.com." },
];

const DownloadPage: React.FC = () => {
  const { canPrompt, installed, platform, install } = useInstallApp();
  const [note, setNote] = useState<string | null>(null);
  const current = platforms.find((p) => p.id === platform);

  const onInstall = async () => {
    const outcome = await install();
    trackEvent("app_install_prompted", { outcome, source: "download_page" });
    if (outcome === "accepted") setNote("Installed. Manifest is in your apps now.");
    else if (outcome === "unavailable") setNote(current?.fallback ?? current?.steps ?? null);
  };

  return (
    <div className="manifest-page">
      <div className="manifest-page-shell">
        <section className="manifest-page-header">
          <span className="manifest-kicker">Download</span>
          <h1 className="manifest-page-title mt-2">Manifest on your computer and phone.</h1>
          <p className="manifest-subtitle mt-3 max-w-3xl text-sm">
            Install Manifest as an app. It is the same Manifest as the website, in its own window, and it updates itself
            with every release.
          </p>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            {installed ? (
              <p className="text-sm font-semibold">You are using the Manifest app. It is up to date.</p>
            ) : platform === "iphone" ? (
              <a
                className="manifest-control manifest-control-primary"
                href={IPHONE_BETA_URL}
                target="_blank"
                rel="noreferrer"
                onClick={() => trackEvent("app_install_prompted", { outcome: "testflight", source: "download_page" })}
              >
                Get the iPhone beta
              </a>
            ) : canPrompt ? (
              <button type="button" className="manifest-control manifest-control-primary" onClick={() => void onInstall()}>
                Install app
              </button>
            ) : current ? (
              <p className="max-w-2xl text-sm">{current.fallback ?? current.steps}</p>
            ) : (
              <p className="max-w-2xl text-sm">
                This browser can't install apps. Open manifeststartup.com in Chrome, Edge or Safari to install Manifest.
              </p>
            )}
          </div>
          {note ? (
            <p role="status" className="mt-3 max-w-2xl text-sm">
              {note}
            </p>
          ) : null}
        </section>

        <section aria-labelledby="why-app" className="mt-8">
          <h2 id="why-app" className="text-lg font-bold">
            Why install it
          </h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {reasons.map((reason) => (
              <div key={reason.title} className="manifest-card p-4">
                <p className="font-bold">{reason.title}</p>
                <p className="mt-1 text-sm text-neutral600 dark:text-gray400">{reason.copy}</p>
              </div>
            ))}
          </div>
        </section>

        <section aria-labelledby="every-device" className="mt-8">
          <h2 id="every-device" className="text-lg font-bold">
            On every device
          </h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {platforms.map((p) => (
              <div key={p.id} className="manifest-card p-4">
                <p className="font-bold">{p.name}</p>
                <p className="mt-1 text-sm text-neutral600 dark:text-gray400">{p.steps}</p>
                {p.id === "iphone" ? (
                  <a className="mt-2 inline-block text-sm font-semibold underline" href={IPHONE_BETA_URL} target="_blank" rel="noreferrer">
                    iPhone beta on TestFlight
                  </a>
                ) : null}
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};

export default DownloadPage;
