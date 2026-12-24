import DOMPurify from "dompurify";

/** A version of the note, ready to show, with the words that are new in it marked. */
export interface VersionPreview {
  html: string;
  change: "new" | "removed" | "same" | "first";
}

const BLOCK = "p,h1,h2,h3,h4,h5,h6,pre,li,td,th";
export const NEW_BLOCK_CLASS = "manifest-version-new";

/** Text only: links keep their look but can't navigate away from the history. */
const clean = (html: string) =>
  DOMPurify.sanitize(html, {
    RETURN_DOM: true,
    FORBID_TAGS: ["style", "img", "video", "audio", "form", "input", "button"],
    FORBID_ATTR: ["href", "style", "id", "class"],
  }) as HTMLElement;

const blocks = (root: HTMLElement) =>
  Array.from(root.querySelectorAll<HTMLElement>(BLOCK)).filter((el) => !el.querySelector(BLOCK) && el.textContent?.trim());

const keyOf = (el: HTMLElement) => `${el.tagName} ${el.textContent?.trim()}`;

/** `older` is the version just before this one, or null for the first. */
export function previewVersion(html: string, older: string | null): VersionPreview {
  const root = clean(html);
  if (older === null) return { html: root.innerHTML, change: "first" };

  const before = new Map<string, number>();
  for (const el of blocks(clean(older))) before.set(keyOf(el), (before.get(keyOf(el)) ?? 0) + 1);

  let added = false;
  for (const el of blocks(root)) {
    const left = before.get(keyOf(el)) ?? 0;
    if (left > 0) before.set(keyOf(el), left - 1);
    else {
      el.classList.add(NEW_BLOCK_CLASS);
      added = true;
    }
  }
  const removed = Array.from(before.values()).some((count) => count > 0);
  return { html: root.innerHTML, change: added ? "new" : removed ? "removed" : "same" };
}
