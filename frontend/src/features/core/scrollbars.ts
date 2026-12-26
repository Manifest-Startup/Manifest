/** How long a scroll bar stays after the last scroll, like macOS. */
export const SCROLLBAR_LINGER_MS = 800;

/**
 * Marks whatever is scrolling with `data-scrolling`, so index.css shows its scroll bar only
 * then. One passive listener covers every pane, including ones added later.
 */
export const showScrollbarsWhileScrolling = (): (() => void) => {
  const timers = new Map<Element, number>();
  const onScroll = (event: Event) => {
    const pane = event.target instanceof Element ? event.target : document.documentElement;
    window.clearTimeout(timers.get(pane));
    pane.setAttribute("data-scrolling", "");
    timers.set(
      pane,
      window.setTimeout(() => {
        pane.removeAttribute("data-scrolling");
        timers.delete(pane);
      }, SCROLLBAR_LINGER_MS),
    );
  };
  document.addEventListener("scroll", onScroll, { capture: true, passive: true });
  return () => document.removeEventListener("scroll", onScroll, { capture: true });
};
