import type { LiveCaption } from './liveVoice';

/**
 * Getting unstuck in a voice conversation (issues #129 and #153).
 *
 * Speech recognition sometimes returns fragments ("SIFE", "sifa id") and the assistant asks
 * what was meant, again and again. These helpers notice that loop so the panel can offer a
 * clear way out (type it, or start over), and turn the Open Media connect link an answer may
 * carry into a button instead of a URL read off the screen.
 */

const CLARIFYING = [
  /\bdid you (?:say|mean)\b/i,
  /\bwhat (?:do|did) you mean\b/i,
  /\b(?:i'm|i am) (?:hearing|not sure what)\b/i,
  /\b(?:didn't|did not|couldn't|could not) (?:catch|quite catch|hear|make out|understand)\b/i,
  /\b(?:say|repeat) (?:that|it) again\b/i,
  /\bcould you (?:repeat|clarify|spell|say)\b/i,
  /\bnot sure i (?:follow|understood|caught)\b/i,
  /\bwhich (?:one|do you mean)\b/i,
  /^\s*(?:sorry|pardon)\s*\?/i,
];

/** An assistant line that asks the person to clarify what they said. */
export function isClarifyingAsk(text: string): boolean {
  return CLARIFYING.some(pattern => pattern.test(text));
}

/**
 * True when the assistant asked for clarification on its last two turns in a row, with the
 * person answering in between: the conversation is going in circles.
 */
export function isStuckInClarification(captions: LiveCaption[]): boolean {
  const asks: boolean[] = [];
  let sawUserSince = false;
  for (let i = captions.length - 1; i >= 0 && asks.length < 2; i -= 1) {
    const caption = captions[i];
    if (caption.role === 'user') {
      sawUserSince = true;
      continue;
    }
    if (asks.length === 1 && !sawUserSince) continue; // one answer split over two captions
    asks.push(isClarifyingAsk(caption.text));
    sawUserSince = false;
  }
  return asks.length === 2 && asks.every(Boolean);
}

const CONNECT_LINK = /https?:\/\/[^\s)]+\/api\/auth\/open-media\/start[^\s)]*/i;

export interface ConnectSplit {
  /** The words to show, without the URL. */
  text: string;
  /** The one-tap Open Media connect link, if the answer carried one. */
  url: string | null;
  reconnect: boolean;
}

/** Pull the Open Media connect link out of an answer so it shows as a button. */
export function splitConnectLink(text: string): ConnectSplit {
  const match = text.match(CONNECT_LINK);
  if (!match) return { text, url: null, reconnect: false };
  const url = match[0].replace(/[.,;:!?'"]+$/, '');
  const words = text
    .replace(match[0], '')
    // The button says how to connect; the line keeps only what happened.
    .replace(/\s*(?:Re)?connect it with one tap\b[\s\S]*$/i, '')
    .replace(/\s*:\s*[—–-]\s*/g, '. ') // "with one tap: — then" → "with one tap. then"
    .replace(/\s*[—–-]\s*then\b/gi, '. Then')
    .replace(/\.\s+then\b/g, '. Then')
    .replace(/\s*:\s*$/, '.')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return { text: words, url, reconnect: /expired|reconnect/i.test(text) };
}
