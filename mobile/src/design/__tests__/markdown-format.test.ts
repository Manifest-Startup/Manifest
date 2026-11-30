import { currency, displayName, parseDate, relativeTime } from '../format';
import { parseInline, parseMarkdown, plainText } from '../markdown-parse';
import { gradientFor, hashSeed, hexOr } from '../tokens';

describe('Markdown', () => {
  it('parses headings, lists, quotes, rules and code', () => {
    const blocks = parseMarkdown('# Title\n\nSome **bold** text\nwrapped.\n\n- one\n  - nested\n1. first\n> quote\n---\n```\ncode\n```');
    expect(blocks.map((b) => b.kind)).toEqual(['heading', 'paragraph', 'bullet', 'bullet', 'number', 'quote', 'rule', 'code']);
    expect(blocks[3]).toMatchObject({ kind: 'bullet', depth: 1 });
  });

  it('parses tables', () => {
    const [table] = parseMarkdown('| A | B |\n|---|---|\n| 1 | 2 |');
    expect(table).toMatchObject({ kind: 'table' });
    if (table.kind === 'table') expect(table.rows).toHaveLength(1);
  });

  it('parses inline emphasis, code and links', () => {
    expect(parseInline('a **b** *c* `d` [e](https://x.y)').map((p) => p.kind)).toEqual(['text', 'strong', 'text', 'em', 'text', 'code', 'text', 'link']);
  });

  it('makes plain previews', () => {
    expect(plainText('## Problem\n\nPeople **hate** waiting.')).toBe('Problem People hate waiting.');
    expect(plainText(null)).toBe('');
  });
});

describe('format', () => {
  it('treats naive timestamps as UTC', () => {
    expect(parseDate('2026-11-18T08:59:02.123456')?.toISOString()).toBe('2026-11-18T08:59:02.123Z');
    expect(parseDate('nonsense')).toBeNull();
  });

  it('shows short relative times', () => {
    const now = new Date('2026-11-29T12:00:00Z');
    expect(relativeTime('2026-11-29T11:59:30Z', now)).toBe('now');
    expect(relativeTime('2026-11-29T11:15:00Z', now)).toBe('45m');
  });

  it('formats money', () => {
    expect(currency(1234.5)).toBe('$1,235');
    expect(currency(12.5)).toBe('$12.50');
    expect(currency(2_500_000, true)).toBe('$2.5M');
  });

  it('picks a display name', () => {
    expect(displayName({ firstName: 'Ada', lastName: 'Lovelace', email: 'a@b.c' })).toBe('Ada Lovelace');
    expect(displayName({ email: 'founder@x.com' })).toBe('founder');
  });
});

describe('tokens', () => {
  it('gives each seed a stable gradient', () => {
    expect(hashSeed('idea-1')).toBe(hashSeed('idea-1'));
    expect(gradientFor('idea-1')).toEqual(gradientFor('idea-1'));
  });

  it('validates API colours', () => {
    expect(hexOr('#FF0000', '#000')).toBe('#FF0000');
    expect(hexOr('red', '#000')).toBe('#000');
  });
});
