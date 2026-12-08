import { useEffect, useRef, useState } from 'react';

import { markdownToHtml, titleFrom } from './markdown';
import { useSaveNote } from './queries';

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

const DELAY_MS = 1200; // the web editor's autosave delay

/**
 * Saves a note the way the web editor does: a moment after typing stops, and once more
 * on leaving. A new note is created on its first save, never while it's still empty.
 * Saves run one at a time, so a create can't race an update.
 */
export function useAutosave(initialId: string | null, onServer: string, onCreated: (id: string) => void) {
  const save = useSaveNote();
  const id = useRef(initialId);
  const queue = useRef<Promise<void>>(Promise.resolve());
  /** `title\nbody` as last saved, so opening a note doesn't save it again. */
  const saved = useRef<string | null>(onServer);
  const pending = useRef<{ title: string; body: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [status, setStatus] = useState<SaveStatus>('idle');

  function flush() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const next = pending.current;
    pending.current = null;
    if (!next) return queue.current;
    const key = `${next.title}\n${next.body}`;
    queue.current = queue.current.then(async () => {
      if (key === saved.current) return;
      if (!id.current && !next.title.trim() && !next.body.trim()) return;
      setStatus('saving');
      try {
        const idea = await save.mutateAsync({
          id: id.current,
          draft: { title: next.title.trim() || titleFrom(next.body), description: markdownToHtml(next.body) },
        });
        saved.current = key;
        if (!id.current) {
          id.current = idea.ideaId;
          onCreated(idea.ideaId);
        }
        setStatus('saved');
      } catch {
        // Kept as pending, so the next edit or leaving the note tries again.
        pending.current ??= next;
        setStatus('error');
      }
    });
    return queue.current;
  }

  function change(title: string, body: string) {
    pending.current = { title, body };
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), DELAY_MS);
  }

  // Leaving the note saves what's left.
  useEffect(() => () => void flush(), []); // eslint-disable-line react-hooks/exhaustive-deps

  return { change, flush, status };
}
