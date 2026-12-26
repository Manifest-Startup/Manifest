import type { InboxItem } from "features/core/apollo/operationTypes";

export interface BodySegment {
  text: string;
  url?: string | null;
}

/** A link Open Media could only name by its site ("example.com ↗"): usually a picture in the email. */
const BARE_SITE_LINK = /^[\w-]+(\.[\w-]+)+ ↗$/;
/** Spaces and the invisible characters emails pad themselves with. */
const PADDING = "[^\\S\\n]|\\u034f|[\\u00ad\\u200b-\\u200f\\u2060\\ufeff]";
const PARAGRAPH_BREAK = new RegExp(`\\n(?:(?:${PADDING})*\\n)+`);
const BLANK = new RegExp(`^(?:\\n|${PADDING})*$`);

const isBlank = (text: string) => BLANK.test(text);

/**
 * An email or chat body as paragraphs: any run of blank lines is one break, a site's unnamed
 * links repeated side by side are shown once, and neighbouring links never run together.
 */
export const bodyParagraphs = (body: InboxItem["body"]): BodySegment[][] => {
  const paragraphs: BodySegment[][] = [[]];
  for (const { text, url } of body) {
    if (url) {
      paragraphs[paragraphs.length - 1].push({ text: text.trim() || url, url });
      continue;
    }
    text.split(PARAGRAPH_BREAK).forEach((part, index) => {
      if (index > 0) paragraphs.push([]);
      if (part) paragraphs[paragraphs.length - 1].push({ text: part });
    });
  }
  return paragraphs.map(tidyParagraph).filter((paragraph) => paragraph.length > 0);
};

const tidyParagraph = (segments: BodySegment[]): BodySegment[] => {
  const out: BodySegment[] = [];
  let lastLink: BodySegment | undefined;
  for (const segment of segments) {
    if (!segment.url) {
      out.push(segment);
      if (!isBlank(segment.text)) lastLink = undefined;
      continue;
    }
    if (lastLink?.text === segment.text && BARE_SITE_LINK.test(segment.text)) continue;
    if (out[out.length - 1]?.url) out.push({ text: " " });
    out.push(segment);
    lastLink = segment;
  }
  while (out.length && !out[0].url && isBlank(out[0].text)) out.shift();
  while (out.length && !out[out.length - 1].url && isBlank(out[out.length - 1].text)) out.pop();
  if (out.length && !out[0].url) out[0] = { text: out[0].text.replace(/^\s+/, "") };
  const last = out.length - 1;
  if (out.length && !out[last].url) out[last] = { text: out[last].text.replace(/\s+$/, "") };
  return out;
};

/** At least this many lines, whatever the width: a line holds at most about 85 characters. */
const LINE_CHARS = 85;
const LONG_LINES = 11;

/** Long bodies open shortened, with "Show more". */
export const isLongBody = (paragraphs: BodySegment[][]) =>
  paragraphs
    .flatMap((paragraph) => paragraph.map((segment) => segment.text).join("").split("\n"))
    .reduce((lines, line) => lines + Math.max(1, Math.ceil(line.length / LINE_CHARS)), 0) > LONG_LINES;
