import type { InboxItem, InboxSegment } from '@/core/api/types';
import { parseDate } from '@/design/format';

import type { OutboxItem, OutboxState } from './queries';

/** One bubble, from the server or still on its way out. */
export interface MessageRow {
  type: 'message';
  key: string;
  mine: boolean;
  senderName: string | null;
  subject: string | null;
  body: InboxSegment[];
  attachmentCount: number;
  at: Date | null;
  /** Set only for messages you sent from this screen that the server hasn't shown yet. */
  state?: OutboxState;
  clientId?: string;
  groupStart: boolean;
  groupEnd: boolean;
  /** "Delivered", "Sending…" or "Not delivered": only on your latest message, or a failed one. */
  status?: string;
}

export interface TimeRow {
  type: 'time';
  key: string;
  label: string;
}

export type ThreadRow = MessageRow | TimeRow;

/** A new time label when this much time passes between messages, as in Messages. */
const timeGapMs = 60 * 60 * 1000;
/** Messages from the same person this close together share one rounded group. */
const groupGapMs = 3 * 60 * 1000;

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
const clock = (date: Date) => date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

/** "Today 9:41 PM", "Yesterday 9:41 PM", "Monday 9:41 PM", then "Mon, Dec 7 at 9:41 PM". */
export function timeLabel(date: Date, now = new Date()): string {
  if (sameDay(date, now)) return `Today ${clock(date)}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(date, yesterday)) return `Yesterday ${clock(date)}`;
  const days = (now.getTime() - date.getTime()) / 86_400_000;
  if (days < 6 && days > 0) return `${date.toLocaleDateString('en-US', { weekday: 'long' })} ${clock(date)}`;
  const options: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' };
  if (date.getFullYear() !== now.getFullYear()) options.year = 'numeric';
  return `${date.toLocaleDateString('en-US', options)} at ${clock(date)}`;
}

const plain = (body: InboxSegment[]) => body.map((segment) => segment.text).join('').trim();

/**
 * Pairs each sent outbox message with the server's copy of it (same text, else the next message
 * of yours sent after it), so the bubble keeps its key and doesn't flash when the copy arrives.
 * Pure, so it gives the same pairs on every render. Returns server key → outbox client id.
 */
export function matchDelivered(items: InboxItem[], outbox: OutboxItem[]): Map<string, string> {
  const matches = new Map<string, string>();
  const taken = new Set<string>();
  // Newest sends first, each taking the newest unclaimed copy, so sending "hello" twice never
  // pairs the new bubble with the earlier "hello" already in the thread.
  for (const sent of [...outbox].reverse()) {
    if (sent.state !== 'sent') continue;
    const after = (parseDate(sent.at)?.getTime() ?? 0) - 2 * 60 * 1000;
    const mine = items.filter((item) => item.isMine && item.kind === 'message' && !taken.has(item.key) && (parseDate(item.sentAt ?? item.at)?.getTime() ?? 0) >= after).reverse();
    const copy = mine.find((item) => plain(item.body) === sent.text.trim()) ?? mine[0];
    if (copy) {
      matches.set(copy.key, sent.clientId);
      taken.add(copy.key);
    }
  }
  return matches;
}

const statusLabel: Record<OutboxState, string> = { sending: 'Sending…', sent: 'Delivered', failed: 'Not delivered' };

/**
 * The thread in reading order (oldest first): server messages, then what you're still sending,
 * with time labels where an hour or a day passes and groups for runs from one person.
 */
export function buildThreadRows(items: InboxItem[], outbox: OutboxItem[], delivered: Map<string, string>, now = new Date()): ThreadRow[] {
  const settled = new Set(delivered.values());
  const messages: MessageRow[] = [
    ...items
      .filter((item) => item.kind === 'message' || item.body.length > 0)
      .map((item): MessageRow => {
        const clientId = delivered.get(item.key);
        return {
          type: 'message',
          key: clientId ? `out-${clientId}` : item.key,
          mine: item.isMine,
          senderName: item.senderName,
          subject: item.subject,
          body: item.body,
          attachmentCount: item.attachmentCount,
          at: parseDate(item.sentAt ?? item.at),
          groupStart: true,
          groupEnd: true,
        };
      }),
    ...outbox
      .filter((sent) => !settled.has(sent.clientId))
      .map((sent): MessageRow => ({
        type: 'message',
        key: `out-${sent.clientId}`,
        mine: true,
        senderName: null,
        subject: null,
        body: [{ text: sent.text, url: null }],
        attachmentCount: 0,
        at: parseDate(sent.at),
        state: sent.state,
        clientId: sent.clientId,
        groupStart: true,
        groupEnd: true,
      })),
  ];

  // In time order, so a failed send sits where it was written, not after newer replies.
  messages.sort((a, b) => (a.at?.getTime() ?? 0) - (b.at?.getTime() ?? 0));

  const rows: ThreadRow[] = [];
  let previous: MessageRow | undefined;
  for (const message of messages) {
    const gap = previous?.at && message.at ? message.at.getTime() - previous.at.getTime() : Infinity;
    const newTime = !previous || (message.at && previous.at && (!sameDay(message.at, previous.at) || gap >= timeGapMs));
    if (newTime && message.at) rows.push({ type: 'time', key: `time-${message.key}`, label: timeLabel(message.at, now) });
    const sameAuthor = previous && previous.mine === message.mine && (message.mine || previous.senderName === message.senderName);
    if (previous && sameAuthor && !newTime && gap < groupGapMs) {
      previous.groupEnd = false;
      message.groupStart = false;
    }
    rows.push(message);
    previous = message;
  }

  for (const row of rows) if (row.type === 'message' && row.state === 'failed') row.status = statusLabel.failed;
  const latest = messages.at(-1);
  // Only for what you sent from here: an old email of yours doesn't need "Delivered" under it.
  if (latest?.mine && latest.key.startsWith('out-') && latest.state !== 'failed') latest.status = statusLabel[latest.state ?? 'sent'];
  return rows;
}

const urlPattern = /https?:\/\/[^\s<>"')\]]+/g;
const looksLikeUrl = (text: string) => /^(https?:\/\/|www\.)\S+$/i.test(text.trim());

/** "ebay.com ↗" for a link, so tracking URLs don't fill the screen. */
export function linkLabel(url: string): string {
  try {
    return `${new URL(url).hostname.replace(/^www\./, '')} ↗`;
  } catch {
    return 'link ↗';
  }
}

/**
 * Links read as their site's name: a link whose text is the raw URL shows "site.com ↗", and bare
 * URLs inside plain text become the same short, tappable label.
 */
export function readableSegments(body: InboxSegment[]): InboxSegment[] {
  const out: InboxSegment[] = [];
  for (const segment of body) {
    if (segment.url) {
      out.push(looksLikeUrl(segment.text) || segment.text.length > 60 ? { text: linkLabel(segment.url), url: segment.url } : segment);
      continue;
    }
    let last = 0;
    for (const match of segment.text.matchAll(urlPattern)) {
      const start = match.index ?? 0;
      if (start > last) out.push({ text: segment.text.slice(last, start), url: null });
      out.push({ text: linkLabel(match[0]), url: match[0] });
      last = start + match[0].length;
    }
    if (last < segment.text.length) out.push({ text: segment.text.slice(last), url: null });
  }
  return out;
}
