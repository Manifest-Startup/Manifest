import { useEffect } from "react";

/** "<page> · Manifest" for a page title; never repeats "Manifest". */
export function formatPageTitle(title?: string | null): string {
  const clean = (title ?? "").replace(/\s+/g, " ").trim();
  if (!clean) return "Manifest";
  return /\bManifest\b/.test(clean) ? clean : `${clean} · Manifest`;
}

/** Sets the browser tab title while the page is shown (the SPA never reloads the shell). */
export function usePageTitle(title?: string | null): void {
  useEffect(() => {
    document.title = formatPageTitle(title);
  }, [title]);
}

export default usePageTitle;
