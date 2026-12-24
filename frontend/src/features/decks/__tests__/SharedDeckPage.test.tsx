import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MockedProvider } from '@apollo/client/testing/react';

import { GET_SHARED_DECK } from 'features/core/apollo/queries';
import SharedDeckPage from '../SharedDeckPage';

const show = (sharedDeck: { title: string; deck: string } | null) =>
  render(
    <MockedProvider mocks={[{ request: { query: GET_SHARED_DECK, variables: { token: 't' } }, result: { data: { sharedDeck } } }]}>
      <SharedDeckPage token="t" />
    </MockedProvider>,
  );

const deck = '# Slide 1: Pantry\n\nFills itself in.\n\n# Slide 2: Problem\n\n<script>alert(1)</script>\n\n[site](https://a.test) [bad](javascript:alert(1))';

describe('SharedDeckPage', () => {
  it('shows the slides and moves with the keyboard', async () => {
    show({ title: 'Pantry', deck });
    expect(await screen.findByText('1 of 2')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: ' ' });
    expect(screen.getByRole('heading', { name: 'Problem' })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Home' });
    expect(screen.getByRole('heading', { name: 'Pantry' })).toBeInTheDocument();
    expect(document.title).toBe('Pantry');
  });

  it('never runs what a deck contains', async () => {
    const { container } = show({ title: 'Pantry', deck });
    await screen.findByText('1 of 2');
    fireEvent.keyDown(window, { key: 'End' });
    expect(container.querySelector('script')).toBeNull();
    expect(screen.getByText('site')).toHaveAttribute('rel', expect.stringContaining('noopener'));
    expect(screen.getByText('bad').getAttribute('href') || '').not.toContain('javascript');
  });

  it('says so when the link is off', async () => {
    show(null);
    expect(await screen.findByRole('heading', { name: 'This link is off' })).toBeInTheDocument();
  });
});
