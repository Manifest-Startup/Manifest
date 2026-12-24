import React from 'react';
import { MockedProvider } from '@apollo/client/testing/react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import SimilarIdeas from 'features/ideas/components/SimilarIdeas';
import { landscapeVar } from 'features/core/apollo/localState';
import { IDEA_LANDSCAPE } from 'features/core/apollo/queries';
import type { IdeaLandscape, LandscapeItem } from 'features/core/apollo/operationTypes';

jest.mock('react-markdown', () => ({ __esModule: true, default: () => null }));
jest.mock('remark-gfm', () => () => {});

const item = (over: Partial<LandscapeItem>): LandscapeItem => ({
  kind: 'product', title: 'Planner', source: 'App Store', url: 'https://a.example', snippet: null, year: 2020,
  metric: null, ideaId: null, image: null, screenshot: null, price: null, ...over,
});

const data: IdeaLandscape = {
  query: 'meal plan', terms: ['meal plan'], aiAvailable: true, summaryBy: 'sources',
  summary: [{ lead: 'Competitive landscape', sentences: [{ text: 'Planner plans', citations: [1], quote: null }] }],
  items: [
    item({ title: 'Planner: Meals', snippet: 'Big Co · Plans your week.', metric: '4.8★ from 2k ratings · Free' }),
    item({ title: 'Pantry Pal', url: 'https://b.example' }),
    item({ kind: 'complaint', source: 'App Store reviews', title: 'Slow', snippet: 'I type everything by hand.', metric: '2★ review · Planner: Meals' }),
  ],
  sources: [{ name: 'App Store', ok: true, count: 2 }, { name: 'npm', ok: false, count: 0 }],
  insight: {
    take: [
      { text: 'People can already use Planner', citations: [1], quote: null, basis: 'observed' },
      { text: 'Typing may be the opening', citations: [3], quote: null, basis: 'reading' },
      { text: 'Nobody knows if people would pay', citations: [], quote: null, basis: 'open' },
    ],
    cards: [{ source: 1, problem: null, audience: 'Busy families', relation: null, difference: 'No receipt scanning' }],
    visuals: [{
      kind: 'comparison', takeaway: 'Both are free', note: null, columns: ['Price'], points: [],
      rows: [{ source: 1, cells: ['Free'] }, { source: 2, cells: ['Free'] }],
    }],
    nextStep: { text: 'Ask a few people who use Planner', question: 'What do people dislike about Planner?' },
  },
};

const variables = { text: 'my note', question: 'What do people dislike about Planner?', earlier: [] };
const show = (mocks: React.ComponentProps<typeof MockedProvider>['mocks'] = []) => {
  landscapeVar({ one: { loading: false, error: null, data, text: 'my note' } });
  return render(
    <MockedProvider mocks={mocks}>
      <MemoryRouter><SimilarIdeas ideaId="one" /></MemoryRouter>
    </MockedProvider>,
  );
};

describe('Similar ideas, read', () => {
  it('keeps what sources say apart from our reading and what is unknown', () => {
    const { container } = show();
    const read = Array.from(container.querySelector('.manifest-summary')!.querySelectorAll('p')).map((p) => p.textContent);
    expect(read[0]).toContain('People can already use Planner');
    expect(read[1]).toContain('Our reading. Typing may be the opening');
    expect(read[2]).toContain('Still open. Nobody knows if people would pay');
  });

  it('gives each product its audience, difference and reviews, and links to the source', () => {
    const { container } = show();
    const card = container.querySelector('.manifest-insight-card')!;
    expect(card).toHaveTextContent('Busy families · App Store');
    expect(card).toHaveTextContent('Plans your week.');
    expect(card).toHaveTextContent('No receipt scanning');
    expect(card).toHaveTextContent('I type everything by hand.');
    expect(card).not.toHaveTextContent('Big Co');
    expect(card.querySelector('a')).toHaveAttribute('href', 'https://a.example');
  });

  it('keeps the evidence one step away and names the sources that did not answer', () => {
    const { container } = show();
    const evidence = container.querySelector('.manifest-insight-evidence')!;
    expect(evidence).not.toHaveAttribute('open');
    expect(screen.getByText('All the evidence (3)')).toBeInTheDocument();
    expect(evidence).toHaveTextContent('No answer from npm.');
  });

  it('asks the suggested question with the note as context and keeps the first read', async () => {
    const answer = { ...data, insight: { ...data.insight!, take: [{ text: 'They dislike the typing', citations: [3], quote: null, basis: 'observed' }], nextStep: null } };
    show([{ request: { query: IDEA_LANDSCAPE, variables }, result: { data: { ideaLandscape: answer } } }]);
    fireEvent.click(screen.getByRole('button', { name: 'What do people dislike about Planner?' }));
    expect(screen.getByRole('status')).toHaveTextContent('Looking into it');
    expect(await screen.findByText(/They dislike the typing/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'What do people dislike about Planner?' })).toBeInTheDocument();
    expect(screen.getByText(/People can already use Planner/)).toBeInTheDocument();
  });

  it('says so when a question fails and lets it be asked again', async () => {
    show([{ request: { query: IDEA_LANDSCAPE, variables }, error: new Error('offline') }]);
    fireEvent.click(screen.getByRole('button', { name: 'What do people dislike about Planner?' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Try asking again'));
    expect(screen.getByRole('textbox', { name: 'Ask about these findings' })).toBeEnabled();
  });
});
