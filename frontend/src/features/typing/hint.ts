/**
 * The small "tab" key beside a suggestion, shown until the person has used it a few times.
 * Suggestions are for a real keyboard: phones have their own above the keys.
 */
const KEY = "manifest.typing.accepted";
const TEACH = 3;

const accepted = () => {
  try {
    return Number(localStorage.getItem(KEY)) || 0;
  } catch {
    return TEACH;
  }
};

export const showsKeyHint = () => accepted() < TEACH;

export function countAccepted(): void {
  if (!showsKeyHint()) return;
  try {
    localStorage.setItem(KEY, String(accepted() + 1));
  } catch {
    // Private browsing: the hint simply stays.
  }
}

export const hasKeyboard = () =>
  typeof window !== "undefined" && Boolean(window.matchMedia?.("(pointer: fine)")?.matches);

/** Tab or → takes the suggestion; with a modifier the keys keep their usual meaning. */
export const isAcceptKey = (event: { key: string; shiftKey: boolean; altKey: boolean; metaKey: boolean; ctrlKey: boolean }) =>
  (event.key === "Tab" || event.key === "ArrowRight") &&
  !event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey;
