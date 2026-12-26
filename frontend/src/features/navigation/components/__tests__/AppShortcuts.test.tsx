import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { shortcutGroups } from 'features/ideas/components/ShortcutsDialog';

import AppShortcuts from '../AppShortcuts';

const mockCreateAndOpen = jest.fn();
jest.mock('features/ideas/hooks/useCreateIdea', () => ({ useCreateIdea: () => ({ createAndOpen: mockCreateAndOpen }) }));

const renderAt = (signedIn = true) =>
  render(
    <MemoryRouter initialEntries={['/pitch-reels']}>
      <AppShortcuts signedIn={signedIn} />
      <Routes>
        <Route path="/pitch-reels" element={<p>Reels</p>} />
        <Route path="/account" element={<p>Account page</p>} />
      </Routes>
    </MemoryRouter>,
  );

describe('AppShortcuts', () => {
  beforeEach(() => mockCreateAndOpen.mockResolvedValue('new-idea'));

  it('opens the shortcuts sheet with ⌘/ or ? on any page, and Esc closes it', async () => {
    renderAt();
    fireEvent.keyDown(window, { key: '/', ctrlKey: true, metaKey: true }); // ⌘ and Ctrl both held: ignored
    fireEvent.keyDown(window, { key: '?' });
    expect(await screen.findByRole('dialog', { name: 'Keyboard shortcuts' }, { timeout: 10000 })).toBeInTheDocument();
    expect(screen.getByText('Talk to Manifest (voice)')).toBeInTheDocument();
    expect(screen.getByText('Dictate at the cursor (Esc stops)')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Keyboard shortcuts' })).toBeNull();
  });

  it('opens account settings with the platform settings shortcut when signed in', () => {
    renderAt();
    fireEvent.keyDown(window, { key: ',', ctrlKey: true });
    fireEvent.keyDown(window, { key: ',', metaKey: true });
    expect(screen.getByText('Account page')).toBeInTheDocument();
  });

  it('leaves the settings shortcut alone when signed out', () => {
    renderAt(false);
    fireEvent.keyDown(window, { key: ',', ctrlKey: true });
    fireEvent.keyDown(window, { key: ',', metaKey: true });
    expect(screen.getByText('Reels')).toBeInTheDocument();
  });

  it('starts one new idea with ⌥⌘N from any page, however long the keys are held', () => {
    renderAt();
    // ⌥N arrives as a dead key on a Mac, so the key's position decides.
    fireEvent.keyDown(window, { key: 'Dead', code: 'KeyN', altKey: true, ctrlKey: true });
    fireEvent.keyDown(window, { key: 'Dead', code: 'KeyN', altKey: true, ctrlKey: true, repeat: true });
    expect(mockCreateAndOpen).toHaveBeenCalledTimes(1);
    expect(mockCreateAndOpen).toHaveBeenCalledWith('keyboard_shortcut');
  });

  it('names keys the way each platform does, dictation on a key macOS leaves free', () => {
    const keys = (apple: boolean, what: RegExp) =>
      shortcutGroups(apple).flatMap((g) => g.rows).find(([, label]) => what.test(label))?.[0];
    expect(keys(true, /^Dictate/)).toBe('⇧⌘D');
    expect(keys(false, /^Dictate/)).toBe('Ctrl+Shift+D');
    expect(keys(true, /^Back$/)).toBe('⌘[');
    expect(keys(false, /^Back$/)).toBe('Alt+←');
  });
});
