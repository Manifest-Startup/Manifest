import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MockedProvider } from '@apollo/client/testing/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

import { GET_VAULT_FILES } from 'features/core/apollo/queries';
import { resolveVoicePath } from 'features/voice/liveVoice';
import NotesPage from '../NotesPage';
import { importAppleNotes, plainText, savedNotes } from '../notes';

jest.mock('react-markdown', () => ({ children }: { children: string }) => <div data-testid="markdown">{children}</div>);
jest.mock('remark-gfm', () => () => undefined);

const file = (path: string, content: string, updatedAt = '2026-11-28T10:00:00+00:00', deleted = false) => ({
  __typename: 'VaultSyncFile',
  path,
  content,
  deleted,
  updatedAt,
});

const FILES = [
  file(
    'Notes/2026-11-27 Pricing.md',
    '---\ntype: "note"\ntags:\n  - "note"\n---\n# Pricing\n\nCharge **$29** for [[Manifest/Ideas/TideLine|TideLine]].\n',
    '2026-11-27T10:00:00+00:00',
  ),
  file('Notes/Apple Notes/Shopping.md', '---\ntype: "note"\n---\n# Shopping list\n\n- Eggs\n'),
  file('Notes/Gone.md', '# Gone', '2026-11-29T10:00:00+00:00', true),
  file('Memory/General/Likes tea.md', 'Likes tea'),
];

const mocks = [
  {
    request: { query: GET_VAULT_FILES },
    result: { data: { vaultFiles: { __typename: 'VaultSyncPage', files: FILES } } },
  },
];

function Where() {
  const location = useLocation();
  return <p data-testid="where">{location.pathname + location.search}</p>;
}

function renderAt(path: string) {
  return render(
    <MockedProvider mocks={mocks}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/notes" element={<><NotesPage /><Where /></>} />
        </Routes>
      </MemoryRouter>
    </MockedProvider>,
  );
}

test('only live notes under Notes/ are shown, newest first, with their titles', () => {
  const notes = savedNotes(FILES);
  expect(notes.map(n => n.title)).toEqual(['Shopping list', 'Pricing']);
  expect(notes[1].body.startsWith('Charge')).toBe(true);
  expect(notes[0].folder).toBe('Apple Notes');
  expect(plainText(notes[1].body)).toBe('Charge $29 for TideLine.');
});

test('the wall shows every note as a card and opening one shows the reader', async () => {
  renderAt('/notes?view=wall');
  expect(await screen.findByText('Shopping list')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Wall' })).toHaveAttribute('aria-pressed', 'true');
  expect(document.querySelector('.manifest-notes-wall')).not.toBeNull();
  fireEvent.click(screen.getByText('Pricing'));
  expect(screen.getByTestId('where')).toHaveTextContent('path=Notes%2F2026-11-27+Pricing.md');
  expect(screen.getByRole('article', { name: 'Pricing' })).toBeInTheDocument();
  expect(screen.getByTestId('markdown')).toHaveTextContent('Charge **$29** for TideLine.');
});

test('voice opens one saved note straight from its path', async () => {
  const path = resolveVoicePath('/notes?path=Notes%2FApple%20Notes%2FShopping.md');
  expect(path).not.toBeNull();
  renderAt(path as string);
  expect(await screen.findByRole('article', { name: 'Shopping list' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'All notes' }));
  expect(screen.getByTestId('where')).toHaveTextContent(/^\/notes$/);
});

test('search narrows the notes', async () => {
  renderAt('/notes');
  await screen.findByText('Pricing');
  fireEvent.change(screen.getByLabelText('Search notes'), { target: { value: 'eggs' } });
  await waitFor(() => expect(screen.queryByText('Pricing')).toBeNull());
  expect(screen.getByText('Shopping list')).toBeInTheDocument();
});

describe('Apple Notes through the bridge', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  test('a refusal from macOS comes back with what to do', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      json: async () => ({ error: "macOS hasn't allowed Manifest…", code: 'permission_denied' }),
    }) as unknown as typeof fetch;
    await expect(importAppleNotes()).resolves.toEqual({
      ok: false,
      message: "macOS hasn't allowed Manifest…",
      code: 'permission_denied',
    });
  });

  test('no bridge means a plain next step, not an error', async () => {
    global.fetch = jest.fn().mockRejectedValue(new TypeError('Failed to fetch')) as unknown as typeof fetch;
    const result = await importAppleNotes();
    expect(result.code).toBe('no_bridge');
    expect(result.message).toMatch(/upload an export/);
  });
});
