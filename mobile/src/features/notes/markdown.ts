import { marked } from 'marked';

/**
 * An idea's note is stored as HTML (the web editor, TipTap) and kept as Markdown in the
 * vault folder (frontend/src/features/vault/convert.ts, ADR 0011). On the phone it is
 * written as plain Markdown, Apple Notes style, so these two functions are the bridge.
 * They cover what the web editor can express: headings, paragraphs, lists, quotes, code,
 * bold, italic, strikethrough, underline, links, line breaks and rules.
 */

interface Node {
  tag: string; // '' for text
  text?: string;
  attrs?: Record<string, string>;
  children: Node[];
}

const VOID = new Set(['br', 'hr', 'img', 'input', 'meta', 'link', 'col', 'wbr', 'source']);
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

function decode(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, name: string) => {
    if (name[0] === '#') {
      const code = name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[name.toLowerCase()] ?? whole;
  });
}

function parseAttrs(source: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const m of source.matchAll(/([\w:-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
    attrs[m[1].toLowerCase()] = decode(m[3] ?? m[4] ?? m[5] ?? '');
  }
  return attrs;
}

/** A forgiving HTML parser for the small, well-formed HTML the note editor writes. */
function parse(html: string): Node {
  const root: Node = { tag: 'root', children: [] };
  const stack: Node[] = [root];
  const re = /<!--[\s\S]*?-->|<\/?([a-zA-Z][\w-]*)([^>]*)>|([^<]+)|</g;
  for (const m of html.matchAll(re)) {
    const top = stack[stack.length - 1];
    if (m[0].startsWith('<!--')) continue;
    if (m[3] !== undefined || m[0] === '<') {
      top.children.push({ tag: '', text: decode(m[3] ?? '<'), children: [] });
      continue;
    }
    const tag = m[1].toLowerCase();
    if (m[0][1] === '/') {
      const at = stack.map((n) => n.tag).lastIndexOf(tag);
      if (at > 0) stack.length = at;
      continue;
    }
    const node: Node = { tag, attrs: parseAttrs(m[2]), children: [] };
    top.children.push(node);
    if (!VOID.has(tag) && !m[2].trim().endsWith('/')) stack.push(node);
  }
  return root;
}

const BLOCKS = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote', 'pre', 'hr', 'table']);

function inline(nodes: Node[]): string {
  let out = '';
  for (const n of nodes) {
    if (!n.tag) {
      out += n.text!.replace(/\s+/g, ' ');
      continue;
    }
    const inner = inline(n.children);
    switch (n.tag) {
      case 'strong':
      case 'b':
        out += inner.trim() ? `**${inner}**` : inner;
        break;
      case 'em':
      case 'i':
        out += inner.trim() ? `*${inner}*` : inner;
        break;
      case 's':
      case 'del':
      case 'strike':
        out += inner.trim() ? `~~${inner}~~` : inner;
        break;
      case 'u':
        out += `<u>${inner}</u>`;
        break;
      case 'code':
        out += `\`${textOf(n)}\``;
        break;
      case 'a':
        out += n.attrs?.href ? `[${inner}](${n.attrs.href})` : inner;
        break;
      case 'br':
        out += '\n';
        break;
      case 'img':
        out += n.attrs?.src ? `![${n.attrs.alt ?? ''}](${n.attrs.src})` : '';
        break;
      default:
        out += inner;
    }
  }
  return out;
}

function textOf(n: Node): string {
  return n.tag ? n.children.map(textOf).join('') : n.text!;
}

function list(n: Node, depth: number): string {
  const ordered = n.tag === 'ol';
  let index = Number(n.attrs?.start) || 1;
  const indent = '  '.repeat(depth);
  const lines: string[] = [];
  for (const item of n.children.filter((c) => c.tag === 'li')) {
    const marker = ordered ? `${index++}.` : '-';
    const own = item.children.filter((c) => c.tag !== 'ul' && c.tag !== 'ol');
    const text = own.some((c) => BLOCKS.has(c.tag))
      ? own.map((c) => (BLOCKS.has(c.tag) ? inline(c.children) : inline([c]))).join('\n').trim()
      : inline(own).trim();
    lines.push(`${indent}${marker} ${text.replace(/\n/g, `\n${indent}  `)}`);
    for (const sub of item.children.filter((c) => c.tag === 'ul' || c.tag === 'ol')) lines.push(list(sub, depth + 1));
  }
  return lines.join('\n');
}

function blocks(nodes: Node[]): string[] {
  const out: string[] = [];
  let pending: Node[] = [];
  const flush = () => {
    const text = inline(pending).trim();
    if (text) out.push(text);
    pending = [];
  };
  for (const n of nodes) {
    if (!BLOCKS.has(n.tag)) {
      pending.push(n);
      continue;
    }
    flush();
    switch (n.tag) {
      case 'h1':
      case 'h2':
      case 'h3':
      case 'h4':
      case 'h5':
      case 'h6':
        out.push(`${'#'.repeat(Number(n.tag[1]))} ${inline(n.children).trim()}`);
        break;
      case 'ul':
      case 'ol':
        out.push(list(n, 0));
        break;
      case 'blockquote':
        out.push(blocks(n.children).join('\n\n').split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n'));
        break;
      case 'pre':
        out.push(`\`\`\`\n${textOf(n).replace(/\n$/, '')}\n\`\`\``);
        break;
      case 'hr':
        out.push('---');
        break;
      case 'div':
        out.push(...blocks(n.children));
        break;
      default: {
        const text = inline(n.children).trim();
        if (text) out.push(text);
      }
    }
  }
  flush();
  return out.filter(Boolean);
}

const looksLikeHtml = (value: string) => /<\/?(p|h[1-6]|ul|ol|li|br|strong|em|div|blockquote|pre)\b/i.test(value);

/** HTML from the web editor → Markdown for the phone. Plain text passes through untouched. */
export function htmlToMarkdown(value: string | null | undefined): string {
  if (!value?.trim()) return '';
  if (!looksLikeHtml(value)) return value.trim();
  return blocks(parse(value).children).join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Markdown from the phone → HTML the web editor opens unchanged. */
export function markdownToHtml(markdown: string): string {
  if (!markdown.trim()) return '';
  return (marked.parse(markdown, { async: false, gfm: true, breaks: true }) as string).trim();
}

/** One line of plain text for list rows. */
export function previewOf(markdown: string, max = 140): string {
  return markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<\/?u>/g, '')
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
    .replace(/(\*\*|__|\*|_|~~|`)/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

/** A title for an idea that has none yet: its first line, like Apple Notes. */
export function titleFrom(markdown: string): string {
  const first = previewOf(markdown.split('\n').find((line) => line.trim()) ?? '', 80);
  return first || 'New idea';
}

/** Appends a dictated sentence: on the same line after a full stop, otherwise as a new paragraph. */
export function appendDictated(body: string, text: string): string {
  const trimmed = body.replace(/\s+$/, '');
  if (!trimmed) return text;
  return `${trimmed}${/[.!?:]$/.test(trimmed) ? ' ' : '\n\n'}${text}`;
}
