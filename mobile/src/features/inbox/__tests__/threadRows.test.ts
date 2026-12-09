import type { InboxItem } from '@/core/api/types';

import type { OutboxItem } from '../queries';
import { buildThreadRows, matchDelivered, readableSegments, timeLabel, type MessageRow } from '../threadRows';

const item = (key: string, sentAt: string, over: Partial<InboxItem> = {}): InboxItem => ({
  kind: 'message',
  key,
  at: null,
  messageId: key,
  isMine: false,
  senderName: 'Ada',
  sentAt,
  subject: null,
  body: [{ text: `text ${key}`, url: null }],
  attachmentCount: 0,
  quotedHistoryHidden: false,
  groupStart: true,
  groupEnd: true,
  ...over,
});

const now = new Date('2026-12-08T20:00:00');
const messages = (rows: ReturnType<typeof buildThreadRows>) => rows.filter((row): row is MessageRow => row.type === 'message');

describe('thread rows', () => {
  it('groups a quick run from one person and labels the time once', () => {
    const rows = buildThreadRows(
      [item('a', '2026-12-08T19:00:00'), item('b', '2026-12-08T19:01:00'), item('c', '2026-12-08T19:02:00', { isMine: true, senderName: null })],
      [],
      new Map(),
      now,
    );
    expect(rows.map((row) => row.type)).toEqual(['time', 'message', 'message', 'message']);
    const [a, b, c] = messages(rows);
    expect([a.groupStart, a.groupEnd, b.groupStart, b.groupEnd]).toEqual([true, false, false, true]);
    expect([c.groupStart, c.groupEnd]).toEqual([true, true]);
  });

  it('starts a new time label after an hour or a new day', () => {
    const rows = buildThreadRows([item('a', '2026-12-07T09:00:00'), item('b', '2026-12-08T09:00:00'), item('c', '2026-12-08T10:30:00')], [], new Map(), now);
    expect(rows.filter((row) => row.type === 'time')).toHaveLength(3);
  });

  it('shows sending, then delivered, on your latest message only', () => {
    const sending: OutboxItem = { clientId: 'x', text: 'hi', at: '2026-12-08T19:59:00', state: 'sending' };
    const rows = buildThreadRows([item('a', '2026-12-08T19:58:00')], [sending], new Map(), now);
    expect(messages(rows).map((row) => row.status)).toEqual([undefined, 'Sending…']);
  });

  it('keeps a failed message with a way to try again, even when newer ones follow', () => {
    const failed: OutboxItem = { clientId: 'x', text: 'hi', at: '2026-12-08T19:59:00', state: 'failed' };
    const later: OutboxItem = { clientId: 'y', text: 'again', at: '2026-12-08T19:59:30', state: 'sending' };
    const rows = messages(buildThreadRows([], [failed, later], new Map(), now));
    expect(rows.map((row) => row.status)).toEqual(['Not delivered', 'Sending…']);
  });

  it("gives the server's copy the sent bubble's key, so it doesn't flash", () => {
    const sent: OutboxItem = { clientId: 'x', text: 'hello there', at: '2026-12-08T19:59:00', state: 'sent' };
    const server = [item('a', '2026-12-08T19:00:00'), item('m1', '2026-12-08T19:59:01', { isMine: true, body: [{ text: 'hello there', url: null }] })];
    const delivered = matchDelivered(server, [sent]);
    expect(delivered.get('m1')).toBe('x');
    const rows = messages(buildThreadRows(server, [sent], delivered, now));
    expect(rows.map((row) => row.key)).toEqual(['a', 'out-x']);
    expect(rows[1].status).toBe('Delivered');
  });

  it('labels times the way Messages does', () => {
    expect(timeLabel(new Date('2026-12-08T09:41:00'), now)).toBe('Today 9:41 AM');
    expect(timeLabel(new Date('2026-12-07T21:41:00'), now)).toBe('Yesterday 9:41 PM');
    expect(timeLabel(new Date('2026-12-05T09:41:00'), now)).toBe('Saturday 9:41 AM');
    expect(timeLabel(new Date('2026-11-20T09:41:00'), now)).toBe('Fri, Nov 20 at 9:41 AM');
  });

  it('shows links as their site, never a long tracking URL', () => {
    const tracking = 'https://rover.ebay.com/rover/0/0/0?mpre=x&ch=osgood&bu=45729981&trkId=c63bf7af-25da-3efb-af10-4742c2da';
    expect(readableSegments([{ text: tracking, url: tracking }])).toEqual([{ text: 'rover.ebay.com ↗', url: tracking }]);
    expect(readableSegments([{ text: `Track it: ${tracking} today`, url: null }])).toEqual([
      { text: 'Track it: ', url: null },
      { text: 'rover.ebay.com ↗', url: tracking },
      { text: ' today', url: null },
    ]);
    expect(readableSegments([{ text: 'Reveal the recipes', url: 'https://www.hellofresh.com/x' }])).toEqual([{ text: 'Reveal the recipes', url: 'https://www.hellofresh.com/x' }]);
  });

  it('pairs a repeated message with its new copy, not the earlier one', () => {
    const sent: OutboxItem = { clientId: 'x', text: 'hello', at: '2026-12-08T19:59:30', state: 'sent' };
    const server = [
      item('old', '2026-12-08T19:59:00', { isMine: true, body: [{ text: 'hello', url: null }] }),
      item('new', '2026-12-08T19:59:31', { isMine: true, body: [{ text: 'hello', url: null }] }),
    ];
    expect([...matchDelivered(server, [sent]).entries()]).toEqual([['new', 'x']]);
  });

  it('keeps a failed send in time order before newer replies', () => {
    const failed: OutboxItem = { clientId: 'x', text: 'hi', at: '2026-12-08T19:58:00', state: 'failed' };
    const rows = messages(buildThreadRows([item('reply', '2026-12-08T19:59:00')], [failed], new Map(), now));
    expect(rows.map((row) => row.key)).toEqual(['out-x', 'reply']);
  });
});
