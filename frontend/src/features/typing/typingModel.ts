import { PHRASES } from "./phrases";

/**
 * What comes next as someone types, worked out on their own device in well under a millisecond.
 *
 * Three sources, strongest first: the words and phrases they already use (notes opened and
 * messages sent since the page loaded), a short list of everyday phrases, and common English
 * words. Nothing typed is sent anywhere or saved; signing out forgets it.
 *
 * It stays quiet unless it is fairly sure: a wrong guess costs more attention than no guess.
 */
const START = "^";
const TOKEN = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*|[.!?\n]+|[,;:()"“”/]/gu;
const WORD = /^[\p{L}\p{N}]/u;
const PARTIAL = /[\p{L}]+(?:['’][\p{L}]*)?$/u;

/** At most this many words at once: long enough to help, short enough to read at a glance. */
const MAX_WORDS = 5;
const PHRASE_WEIGHT = 2;
const MAX_SOURCE_CHARS = 20_000;

type Counts = Map<string, number>;

const lower = (word: string) => word.replace(/’/g, "'").toLowerCase();

const tokens = (text: string): string[] =>
  (text.match(TOKEN) ?? []).map((token) => (/^[.!?\n]/.test(token) ? START : token));

export class TypingModel {
  private rank = new Map<string, number>();
  private byPrefix = new Map<string, string[]>();
  private words: Counts = new Map();
  /** How the person writes it ("ReceiptCal"), when that isn't plain lower case. */
  private spelling = new Map<string, string>();
  /** What followed each word and each pair of words, and how often. */
  private next = new Map<string, Counts>();
  private sources = new Map<string, string>();

  constructor() {
    for (const line of PHRASES.trim().split("\n")) {
      this.count(line.split(/\s+/).flatMap((part) => (part === START ? [START] : tokens(part))), PHRASE_WEIGHT, false);
    }
  }

  /** Common words, most useful first. */
  setVocabulary(words: string[]): void {
    words.forEach((word, index) => {
      this.rank.set(word, index);
      if (word.length < 4) return;
      const key = word.slice(0, 2);
      const list = this.byPrefix.get(key);
      if (list) list.push(word);
      else this.byPrefix.set(key, [word]);
    });
  }

  /** Learn how the person writes from one text; the same key again replaces what it taught before. */
  learn(key: string, text: string): void {
    const clean = text.slice(-MAX_SOURCE_CHARS);
    const before = this.sources.get(key);
    if (before === clean) return;
    if (before) this.count(tokens(before), -1, true);
    this.sources.set(key, clean);
    this.count(tokens(clean), 1, true);
  }

  private count(list: string[], by: number, theirs: boolean): void {
    const bump = (counts: Counts, key: string) => {
      const total = (counts.get(key) ?? 0) + by;
      if (total > 0) counts.set(key, total);
      else counts.delete(key);
    };
    let a = "";
    let b = theirs ? START : "";
    for (const token of list) {
      const word = lower(token);
      if (theirs && WORD.test(token)) {
        bump(this.words, word);
        if (token !== word && b !== START) this.spelling.set(word, token);
      }
      // The first two words of a sentence have only its start before them.
      const contexts = !b || b === START || word === START ? [] : a ? [b, `${a} ${b}`] : [b];
      for (const context of contexts) {
        let counts = this.next.get(context);
        if (!counts) this.next.set(context, (counts = new Map()));
        bump(counts, word);
        if (!counts.size) this.next.delete(context);
      }
      a = b;
      b = word;
    }
  }

  /** The most likely word after these (one word or two), if one clearly stands out. */
  private follower(context: string, prefix = "", share = 0.5): string | null {
    const counts = this.next.get(context);
    if (!counts) return null;
    let best: string | null = null;
    let most = 0;
    let all = 0;
    counts.forEach((n, word) => {
      if (!word.startsWith(prefix) || word === prefix) return;
      all += n;
      if (n > most) [best, most] = [word, n];
    });
    return best && most >= 2 && most / all >= share && WORD.test(best) ? best : null;
  }

  private complete(partial: string, english: boolean): string | null {
    let best: string | null = null;
    let score = 0;
    this.words.forEach((n, word) => {
      if (!word.startsWith(partial) || word.length < partial.length + 2) return;
      // Seen once and in no dictionary: more likely a slip or a half-typed word.
      if (n < 2 && !this.rank.has(word)) return;
      if (n > score) [best, score] = [word, n];
    });
    if (best) return best;
    if (!english || partial.length < 3) return null;
    const own = this.rank.get(partial) ?? Infinity;
    const found = this.byPrefix
      .get(partial.slice(0, 2))
      ?.find((word) => word.length >= partial.length + 2 && word.startsWith(partial));
    // A finished common word ("form") isn't the start of a rarer one ("format").
    return found && this.rank.get(found)! < own ? found : null;
  }

  /** Text in another language gets the person's own words, never English ones. */
  private looksEnglish(recent: string[]): boolean {
    const words = recent.filter((token) => /^\p{L}{2,}/u.test(token)).slice(-12);
    if (words.length < 4) return true;
    return words.filter((word) => this.rank.has(lower(word)) || this.rank.has(lower(word).replace(/'s$/, ""))).length / words.length >= 0.5;
  }

  /** The text to show after the cursor, or "" for nothing. `before` is the line up to the cursor. */
  suggest(before: string): string {
    const text = before.slice(-300);
    if (!text.trim() || /\s{2}$/.test(text)) return "";
    const partial = text.match(PARTIAL)?.[0] ?? "";
    if (!partial && !/\s$/.test(text)) return "";
    // Part of an address, a link, a tag or a number: leave it alone.
    if (/[\p{N}@#/\\_.-]$/u.test(text.slice(0, text.length - partial.length))) return "";
    const earlier = [START, ...tokens(text.slice(0, text.length - partial.length))];
    const typed = lower(partial);
    const b = lower(earlier[earlier.length - 1]);
    const a = b === START ? "" : lower(earlier[earlier.length - 2] ?? START);

    let word = a ? this.follower(`${a} ${b}`, typed, partial ? 0.4 : 0.5) : null;
    // One word before is a weaker clue, so it needs the start of the next one too.
    if (!word && partial.length >= 2) word = this.follower(b, typed);
    if (!word && partial.length >= 2) word = this.complete(typed, this.looksEnglish(earlier));
    // The word is finished: offer only what clearly follows it.
    if (!word && partial) {
      const following = this.follower(`${b} ${typed}`);
      return following ? ` ${this.phrase(b, typed, following)}` : "";
    }
    if (!word) return "";
    const shown = this.spelling.get(word) ?? word;
    if (partial.length > 2 && partial === partial.toUpperCase()) return shown.toUpperCase().slice(partial.length);
    const rest = this.phrase(b, word);
    return shown.slice(partial.length) + (rest && ` ${rest}`);
  }

  /** Follow on from two words for as long as the next one is clear. */
  private phrase(a: string, b: string, first?: string): string {
    const out: string[] = [];
    let next = first ?? this.follower(`${a} ${b}`);
    while (next && out.length < MAX_WORDS - 1) {
      out.push(this.spelling.get(next) ?? next);
      [a, b] = [b, next];
      next = this.follower(`${a} ${b}`);
    }
    return out.join(" ");
  }
}

let model = new TypingModel();
let vocabulary: Promise<void> | null = null;

/** The one model for this page. */
export const typingModel = () => model;

/** Load the common words the first time someone starts writing. */
export function loadVocabulary(): Promise<void> {
  vocabulary ??= import("./words").then(
    ({ WORDS }) => model.setVocabulary(WORDS.split(" ")),
    () => {
      vocabulary = null; // offline: try again next time
    },
  );
  return vocabulary;
}

let sent = "";

/** A message they sent teaches the next one. */
export function learnFromMessage(text: string): void {
  sent = `${sent}\n${text}`.slice(-MAX_SOURCE_CHARS);
  model.learn("messages", sent);
}

/** Signing out: nothing one person wrote is offered to the next. */
export function forgetTyping(): void {
  model = new TypingModel();
  vocabulary = null;
  sent = "";
}
