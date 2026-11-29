/**
 * Saved notes (issue #159): the Markdown notes in the person's vault, as the account keeps
 * them (`vaultFiles`). Notes saved by voice, `/note`, the vault folder or the Apple Notes
 * import all live under `Notes/`.
 */
import type { VaultFile } from 'features/core/apollo/operationTypes';
import { bridgeUrl } from 'features/voice/localAgent';

export interface SavedNote {
  path: string;
  title: string;
  /** The note's text without its front matter and title heading. */
  body: string;
  /** A short plain-text preview for list rows and wall cards. */
  preview: string;
  folder: string;
  tags: string[];
  updatedAt: string | null;
}

const FRONT_MATTER = /^---\n([\s\S]*?)\n---\n?/;

function frontMatter(content: string): { meta: string; rest: string } {
  const match = content.match(FRONT_MATTER);
  return match ? { meta: match[1], rest: content.slice(match[0].length) } : { meta: '', rest: content };
}

function tagsOf(meta: string): string[] {
  const block = meta.match(/^tags:\n((?:\s+-\s.*\n?)+)/m);
  if (!block) return [];
  return block[1]
    .split('\n')
    .map(line => line.replace(/^\s+-\s*/, '').replace(/^"|"$/g, '').trim())
    .filter(Boolean);
}

/** Markdown to a one-paragraph preview: no syntax, links as their words. */
export function plainText(markdown: string): string {
  return markdown
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, (_, target: string) => target.split('/').pop() ?? target)
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/[*_`>~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function toSavedNote(file: VaultFile): SavedNote {
  const { meta, rest } = frontMatter(file.content ?? '');
  const name = file.path.split('/').pop()?.replace(/\.md$/, '') ?? file.path;
  const heading = rest.match(/^\s*#\s+(.+)\n?/);
  const title = heading ? heading[1].trim() : name.replace(/^\d{4}-\d{2}-\d{2}\s+/, '');
  const body = (heading ? rest.slice(rest.indexOf(heading[0]) + heading[0].length) : rest).trim();
  const parts = file.path.split('/');
  return {
    path: file.path,
    title: title || 'Untitled note',
    body,
    preview: plainText(body).slice(0, 280),
    folder: parts.length > 2 ? parts.slice(1, -1).join(' › ') : '',
    tags: tagsOf(meta),
    updatedAt: file.updatedAt,
  };
}

/** The notes to show: live Markdown files under Notes/, newest first. */
export function savedNotes(files: VaultFile[]): SavedNote[] {
  return files
    .filter(file => !file.deleted && file.path.startsWith('Notes/') && file.path.endsWith('.md'))
    .map(toSavedNote)
    .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
}

export function matches(note: SavedNote, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const haystack = `${note.title} ${note.body} ${note.folder} ${note.tags.join(' ')}`.toLowerCase();
  return words.every(word => haystack.includes(word));
}

export function noteDate(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
}

// ---- Apple Notes on this Mac (issue #155), through `manifest bridge` ----

export interface AppleNotesResult {
  ok: boolean;
  message: string;
  /** permission_denied / permission_pending: macOS hasn't let the bridge read Notes. */
  code?: string;
}

/** Read Apple Notes on this Mac and save them to the account. Never throws. */
export async function importAppleNotes(timeoutMs = 120000): Promise<AppleNotesResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${bridgeUrl()}/notes/apple`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
      signal: controller.signal,
    });
    const body = (await response.json().catch(() => ({}))) as { message?: string; error?: string; code?: string };
    if (response.ok) return { ok: true, message: body.message ?? 'Your Apple Notes are in.' };
    return { ok: false, message: body.error ?? "Apple Notes didn't import. Try again.", code: body.code };
  } catch {
    return {
      ok: false,
      code: 'no_bridge',
      message:
        "Importing straight from Apple Notes needs the Manifest helper on this Mac. Set it up from Settings, then Voice, or upload an export from Ideas, then Import.",
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Open System Settings → Privacy & Security → Automation (only the bridge can). */
export async function openAutomationSettings(): Promise<void> {
  try {
    await fetch(`${bridgeUrl()}/notes/apple`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ openSettings: true }),
    });
  } catch {
    // nothing to open from a browser alone; the message already says where to go
  }
}
