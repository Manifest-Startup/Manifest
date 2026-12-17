import { useEffect } from "react";

/** "<page> · Manifest" for a page title; never repeats "Manifest". */
export function formatPageTitle(title?: string | null): string {
  const clean = (title ?? "").replace(/\s+/g, " ").trim();
  if (!clean) return "Manifest";
  return /\bManifest\b/.test(clean) ? clean : `${clean} · Manifest`;
}

const ROUTE_TITLES: [RegExp, string][] = [
  [/^\/(home)?$/, "Manifest — Start with a thought. See where it takes you."],
  [/^\/ideas\/qualify$/, "How strong is this idea?"],
  [/^\/ideas$/, "Your ideas"],
  [/^\/notes$/, "Notes"],
  [/^\/messages(\/|$)/, "Messages"],
  [/^\/pitch-reels$/, "Pitch shorts"],
  [/^\/account\/billing$/, "Billing"],
  [/^\/account$/, "Account"],
  [/^\/portfolio$/, "Your contributions"],
  [/^\/admin\/cost$/, "AI cost"],
  [/^\/login$/, "Sign in to Manifest"],
  [/^\/learn-more$/, "How Manifest works"],
  [/^\/company$/, "Anyfound, Inc."],
  [/^\/download$/, "Download the Manifest app"],
  [/^\/start$/, "Set up Manifest with your AI"],
  [/^\/docs$/, "Manifest documentation"],
  [/^\/docs\/guide$/, "Manifest user guide"],
  [/^\/docs\/api$/, "Manifest API"],
  [/^\/pricing$/, "Pricing"],
  [/^\/legal\/terms$/, "Manifest Terms of Service"],
  [/^\/legal\/privacy$/, "Manifest Privacy Policy"],
  [/^\/about$/, "About Manifest"],
  [/^\/contact$/, "Contact Manifest"],
  [/^\/research$/, "Idea research survey"],
  [/^\/feedback\/survey$/, "Manifest product feedback"],
];

/**
 * The tab title for a route, or null when the page names itself (an idea's workspace uses
 * the idea's title through usePageTitle).
 */
export function routeTitle(pathname: string): string | null {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (/^\/ideas\/(?!qualify$)[^/]+/.test(path)) return null;
  const match = ROUTE_TITLES.find(([pattern]) => pattern.test(path));
  return formatPageTitle(match ? match[1] : null);
}

/** Sets the browser tab title while the page is shown (the SPA never reloads the shell). */
export function usePageTitle(title?: string | null): void {
  useEffect(() => {
    document.title = formatPageTitle(title);
  }, [title]);
}

export default usePageTitle;
