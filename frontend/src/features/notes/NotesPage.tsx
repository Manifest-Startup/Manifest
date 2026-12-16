import React, { useMemo, useState } from 'react';
import { useQuery } from '@apollo/client/react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useSearchParams } from 'react-router-dom';

import { GET_VAULT_FILES } from 'features/core/apollo/queries';
import {
  type AppleNotesResult,
  type SavedNote,
  importAppleNotes,
  matches,
  noteDate,
  openAutomationSettings,
  savedNotes,
} from './notes';
import './notes.css';
import LoadingState from "features/common-ui/LoadingState";

type View = 'list' | 'wall';

/** Apple Notes import runs through the bridge on a Mac; elsewhere there is nothing to read. */
function onMac(): boolean {
  return typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform || navigator.userAgent);
}

/** [[Manifest/Ideas/Name|Name]] → plain words: the reader has no vault to link into. */
function readable(markdown: string): string {
  return markdown
    .replace(/\[\[[^\]|]+\|([^\]]+)\]\]/g, '$1')
    .replace(/\[\[([^\]]+)\]\]/g, (_, target: string) => target.split('/').pop() ?? target);
}

function NoteReader({ note, onClose }: { note: SavedNote; onClose: () => void }) {
  return (
    <article className="manifest-note-reader" aria-label={note.title}>
      <header>
        <button type="button" className="manifest-note-back" onClick={onClose}>
          All notes
        </button>
        <h2>{note.title}</h2>
        <p className="manifest-note-meta">
          {[noteDate(note.updatedAt), note.folder].filter(Boolean).join(' · ')}
        </p>
      </header>
      <div className="manifest-note-body">
        {note.body ? (
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{readable(note.body)}</ReactMarkdown>
        ) : (
          <p className="manifest-note-empty">This note is empty.</p>
        )}
      </div>
    </article>
  );
}

function AppleNotesImport({ onImported }: { onImported: () => void }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<AppleNotesResult | null>(null);
  const permission = result?.code === 'permission_denied' || result?.code === 'permission_pending';
  return (
    <div className="manifest-notes-import">
      <button
        type="button"
        className="manifest-notes-button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setResult(null);
          const outcome = await importAppleNotes();
          setBusy(false);
          setResult(outcome);
          if (outcome.ok) onImported();
        }}
      >
        {busy ? 'Reading Apple Notes…' : 'Import from Apple Notes'}
      </button>
      {busy ? (
        <p className="manifest-notes-hint" role="status">
          If macOS asks whether Manifest may use Notes, choose Allow.
        </p>
      ) : null}
      {result ? (
        <p className={`manifest-notes-hint${result.ok ? '' : ' is-problem'}`} role="status">
          {result.message}
          {permission ? (
            <>
              {' '}
              <button type="button" className="manifest-notes-link" onClick={() => void openAutomationSettings()}>
                Open Automation settings
              </button>
            </>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}

const NotesPage: React.FC = () => {
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState('');
  const { data, loading, error, refetch } = useQuery(GET_VAULT_FILES, { fetchPolicy: 'cache-and-network' });
  const notes = useMemo(() => savedNotes(data?.vaultFiles.files ?? []), [data]);
  const shown = useMemo(() => notes.filter(note => matches(note, query)), [notes, query]);
  const view: View = params.get('view') === 'wall' ? 'wall' : 'list';
  const openPath = params.get('path');
  const open = openPath ? notes.find(note => note.path === openPath) : undefined;

  const go = (next: { view?: View; path?: string | null }) => {
    const updated = new URLSearchParams(params);
    if (next.view) updated.set('view', next.view);
    if (next.view === 'list') updated.delete('view');
    if (next.path === null) updated.delete('path');
    else if (next.path) updated.set('path', next.path);
    setParams(updated);
  };

  return (
    <div className="manifest-notes-page">
      <header className="manifest-notes-header">
        <div>
          <h1 className="manifest-page-title">Notes</h1>
          <p className="manifest-subtitle mt-1 text-sm">
            What you've saved by voice, from your agents, your vault folder and Apple Notes.
          </p>
        </div>
        {onMac() ? <AppleNotesImport onImported={() => void refetch()} /> : null}
      </header>

      {open ? (
        <NoteReader note={open} onClose={() => go({ path: null })} />
      ) : (
        <>
          <div className="manifest-notes-toolbar">
            <input
              type="search"
              aria-label="Search notes"
              placeholder="Search notes"
              value={query}
              onChange={event => setQuery(event.target.value)}
            />
            <div className="manifest-notes-views" role="group" aria-label="View">
              {(['list', 'wall'] as View[]).map(option => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={view === option}
                  onClick={() => go({ view: option })}
                >
                  {option === 'list' ? 'List' : 'Wall'}
                </button>
              ))}
            </div>
          </div>

          {openPath && !loading ? (
            <p className="manifest-notes-hint is-problem" role="status">
              That note isn't in your account yet. It may still be syncing from this computer.
            </p>
          ) : null}
          {error ? (
            <p className="manifest-notes-hint is-problem" role="alert">
              Your notes didn't load. <button type="button" className="manifest-notes-link" onClick={() => void refetch()}>Try again</button>
            </p>
          ) : null}
          {loading && !data ? <LoadingState className="manifest-notes-hint" label="Loading your notes…" /> : null}
          {!loading && !error && notes.length === 0 ? (
            <div className="manifest-notes-empty-state">
              <h2>No notes yet</h2>
              <p>Say "save a note" while you talk, or import your Apple Notes.</p>
            </div>
          ) : null}
          {notes.length > 0 && shown.length === 0 ? (
            <p className="manifest-notes-hint">No notes match "{query}".</p>
          ) : null}

          <ul className={view === 'wall' ? 'manifest-notes-wall' : 'manifest-notes-list'}>
            {shown.map(note => (
              <li key={note.path}>
                <button type="button" className="manifest-note-card" onClick={() => go({ path: note.path })}>
                  <span className="manifest-note-title">{note.title}</span>
                  <span className="manifest-note-preview">{note.preview || 'Empty note'}</span>
                  <span className="manifest-note-meta">
                    {[noteDate(note.updatedAt), note.folder].filter(Boolean).join(' · ')}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
};

export default NotesPage;
