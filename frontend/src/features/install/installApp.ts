/**
 * Installing Manifest as an app (the site's web app manifest, `public/manifest.json`).
 *
 * The installed app is the website in its own window: it loads the same deployed code,
 * so it is the same Manifest on every release (see `features/core/appUpdates.ts` for
 * windows left open across a deploy). Chrome, Edge, Arc and Brave fire
 * `beforeinstallprompt` once, early, so `captureInstallPrompt()` runs at boot and keeps
 * the event for the "Install app" buttons.
 */
import { useEffect, useState } from "react";

type InstallOutcome = "accepted" | "dismissed" | "unavailable";
type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

/** Public beta of the iPhone app (the Expo app in `mobile/`). */
export const IPHONE_BETA_URL = "https://testflight.apple.com/join/p1HBVBdY";

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let installedNow = false;
let captured = false;
const subscribers = new Set<() => void>();
const notify = () => subscribers.forEach((fn) => fn());

export function captureInstallPrompt(): void {
  if (captured || typeof window === "undefined") return;
  captured = true;
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault(); // our own button asks; the address-bar icon still works
    deferredPrompt = event as BeforeInstallPromptEvent;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    installedNow = true;
    notify();
  });
}

/** The iPhone and Android app shows this web app and adds this to its user agent (ADR 0030). */
export const NATIVE_APP_USER_AGENT = /\bManifestApp\//;

/** True inside the installed app's own window (desktop, phone home screen or the native app). */
export function isRunningAsApp(): boolean {
  if (typeof window === "undefined") return false;
  const media = (query: string) => window.matchMedia?.(query)?.matches === true;
  return (
    NATIVE_APP_USER_AGENT.test(navigator.userAgent) ||
    media("(display-mode: standalone)") ||
    media("(display-mode: window-controls-overlay)") ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export type InstallPlatform = "chromium" | "safari-mac" | "iphone" | "android" | "other";

/** Which install route fits this browser. */
export function detectInstallPlatform(
  userAgent: string = typeof navigator === "undefined" ? "" : navigator.userAgent,
  maxTouchPoints: number = typeof navigator === "undefined" ? 0 : navigator.maxTouchPoints || 0,
): InstallPlatform {
  const ua = userAgent;
  // iPadOS reports a Mac user agent; touch gives it away.
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1)) return "iphone";
  if (/Android/.test(ua)) return "android";
  if (/Firefox\//.test(ua)) return "other";
  if (/Chrome\/|Chromium\/|Edg\//.test(ua)) return "chromium";
  if (/Macintosh/.test(ua) && /Safari\//.test(ua)) return "safari-mac";
  return "other";
}

/** Show Chrome's install dialog, if it offered one. */
export async function promptInstall(): Promise<InstallOutcome> {
  const event = deferredPrompt;
  if (!event) return "unavailable";
  deferredPrompt = null; // a prompt can be used once
  notify();
  await event.prompt();
  const { outcome } = await event.userChoice;
  return outcome;
}

export function useInstallApp() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const update = () => setTick((n) => n + 1);
    subscribers.add(update);
    return () => {
      subscribers.delete(update);
    };
  }, []);
  return {
    canPrompt: deferredPrompt !== null,
    installed: installedNow || isRunningAsApp(),
    platform: detectInstallPlatform(),
    install: promptInstall,
  };
}

/** Test helper: forget what this module saw. */
export function resetInstallStateForTests(): void {
  deferredPrompt = null;
  installedNow = false;
  captured = false;
  subscribers.clear();
}
