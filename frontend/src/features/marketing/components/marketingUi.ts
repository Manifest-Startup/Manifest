import React, { useEffect } from "react";

/** Shared helpers for the public marketing pages (styles live under `.mf-landing` in index.css). */

export const GITHUB_URL = "https://github.com/Manifest-Startup/Manifest";

type CSSVars = React.CSSProperties & Record<`--${string}`, string | number>;

/** Inline style that may carry CSS custom properties (stagger indexes, colors). */
export const vars = (values: Record<string, string | number>) => values as CSSVars;

/** Cards (`.mf-card`) light up where the pointer is. Attach to a card or to a grid of cards. */
export const onSpotlight = (event: React.PointerEvent<HTMLElement>) => {
  const card = (event.target as HTMLElement).closest<HTMLElement>(".mf-card");
  if (!card) return;
  const rect = card.getBoundingClientRect();
  card.style.setProperty("--mx", `${event.clientX - rect.left}px`);
  card.style.setProperty("--my", `${event.clientY - rect.top}px`);
};

/**
 * Reveal `.mf-reveal` elements once as they scroll into view, including ones
 * rendered later (loaded documents, install state).
 */
export function useReveal(root: React.RefObject<HTMLElement | null>, key?: unknown) {
  useEffect(() => {
    const container = root.current;
    if (!container) return undefined;
    const pending = () => container.querySelectorAll<HTMLElement>(".mf-reveal:not(.is-in)");

    if (typeof IntersectionObserver === "undefined") {
      const showAll = () => pending().forEach((el) => el.classList.add("is-in"));
      showAll();
      if (typeof MutationObserver === "undefined") return undefined;
      const mutations = new MutationObserver(showAll);
      mutations.observe(container, { childList: true, subtree: true });
      return () => mutations.disconnect();
    }

    const observer = new IntersectionObserver(
      (entries) =>
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add("is-in");
          observer.unobserve(entry.target);
        }),
      { threshold: 0.1 },
    );
    const observeAll = () => pending().forEach((el) => observer.observe(el));
    observeAll();
    container.classList.add("mf-reveal-ready");
    // Printing shows everything, including sections not yet scrolled to.
    const showAll = () => pending().forEach((el) => el.classList.add("is-in"));
    window.addEventListener("beforeprint", showAll);
    const mutations = typeof MutationObserver === "undefined" ? null : new MutationObserver(observeAll);
    mutations?.observe(container, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      mutations?.disconnect();
      window.removeEventListener("beforeprint", showAll);
      container.classList.remove("mf-reveal-ready");
    };
  }, [root, key]);
}
