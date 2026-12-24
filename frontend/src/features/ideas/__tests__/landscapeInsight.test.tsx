import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import PanelResizeHandle from 'features/ideas/components/PanelResizeHandle';
import SimilarIdeas from 'features/ideas/components/SimilarIdeas';
import { landscapeVar } from 'features/core/apollo/localState';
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
    gap: {
      sentences: [{ text: 'Price bothers people most', citations: [3], quote: null, basis: 'observed' }],
      visual: {
        kind: 'bars', takeaway: 'What those low reviews mention', note: null, columns: ['reviews'], rows: [],
        points: [{ label: 'price', x: 0, y: 24, source: 3 }, { label: 'ads', x: 1, y: 9, source: 3 }],
      },
    },
  },
};

const show = (shown = data) => {
  landscapeVar({ one: { loading: false, error: null, data: shown } });
  return render(<MemoryRouter><SimilarIdeas ideaId="one" /></MemoryRouter>);
};

describe('Market research', () => {
  it('reads as one conversation, with no headings or labels', () => {
    const { container } = show();
    const [read] = Array.from(container.querySelectorAll('.manifest-summary p'));
    expect(read).toHaveTextContent(/People can already use Planner.*Typing may be the opening.*Nobody knows if people would pay/);
    expect(container.textContent).not.toMatch(/Our reading|Still open/);
    expect(screen.getAllByRole('heading')).toHaveLength(1);
  });

  it('shows the gap as cited evidence with its picture', () => {
    const { container } = show();
    const gap = container.querySelector('.manifest-insight-gap')!;
    expect(gap).toHaveTextContent('Price bothers people most');
    expect(gap.querySelector('.manifest-cite')).toHaveTextContent('3');
    expect(gap).toHaveTextContent('What those low reviews mention');
  });

  it('gives each product its audience, difference and reviews, and links to the source', () => {
    const { container } = show();
    const card = container.querySelector('.manifest-insight-card')!;
    expect(card).toHaveTextContent('1 · Busy families · App Store');
    expect(card).toHaveTextContent('Plans your week.');
    expect(card).toHaveTextContent('No receipt scanning');
    expect(card).toHaveTextContent('I type everything by hand.');
    expect(card).not.toHaveTextContent('Big Co');
    expect(card.querySelector('a')).toHaveAttribute('href', 'https://a.example');
  });

  it('shows the summary and every other source in the open, keeping cited numbers', () => {
    const { container } = show();
    const list = container.querySelector('.manifest-source-list')!;
    expect(screen.getByText(/Planner plans/).closest('details')).toBeNull();
    expect(list.closest('details')).toBeNull();
    expect(Array.from(list.querySelectorAll('.manifest-source-number')).map((n) => n.textContent)).toEqual(['2', '3']);
    expect(screen.getByText(/npm didn’t answer/)).toBeInTheDocument();
  });

  it('says when a saved key failed, and where to fix it', () => {
    show({ ...data, aiAvailable: true, aiProblem: "OpenAI didn't accept your key." });
    expect(screen.getByText(/didn't accept your key/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Check your key' })).toHaveAttribute('href', '/account#ai-key');
  });

  it('resizes from the keyboard within its limits, and resets', () => {
    const onResize = jest.fn();
    render(<PanelResizeHandle width={350} onResize={onResize} />);
    const edge = screen.getByRole('separator', { name: 'Resize market research' });
    fireEvent.keyDown(edge, { key: 'ArrowLeft' });
    fireEvent.keyDown(edge, { key: 'ArrowRight' });
    fireEvent.doubleClick(edge);
    expect(onResize.mock.calls).toEqual([[374], [340], [null]]);
  });

  it('draws each picture under the paragraph about the same evidence', () => {
    const bars = {
      kind: 'bars', takeaway: 'Where complaints pile up', note: null, columns: ['%'], rows: [],
      points: [{ label: 'Planner', x: 0, y: 40, source: data.items.findIndex((i) => i.kind === 'product') + 1 }],
    };
    const { container } = show({ ...data, insight: { ...data.insight!, visuals: [...data.insight!.visuals, bars] } });
    const figure = container.querySelector('.manifest-summary + [data-kind="bars"]:not(.manifest-insight-gap *)')!;
    expect(figure).toHaveTextContent('Planner40%');
    expect(figure.previousElementSibling).toHaveTextContent(/Planner plans/);
  });

  it('draws who spends the money, with the total and the three sizes', () => {
    const donut = {
      kind: 'donut', takeaway: "Here's who spends it", note: 'Not a forecast', columns: ['$', '$896B'],
      rows: [{ source: 1, cells: ['Everyone (TAM)', '$896B'] }, { source: 1, cells: ['Your customers (SAM)', '$300B'] }],
      points: [{ label: 'Singles', x: 0, y: 600e9, source: 1 }, { label: 'Families', x: 1, y: 300e9, source: 1 }],
    };
    const { container } = show({ ...data, insight: { ...data.insight!, visuals: [donut] } });
    const figure = container.querySelector('[data-kind="donut"]')!;
    expect(figure.querySelectorAll('circle')).toHaveLength(2);
    expect(figure.querySelector('text')).toHaveTextContent('$896B');
    expect(figure.querySelector('li')).toHaveTextContent('Families$300B · 33%');
    expect(figure).toHaveTextContent('Your customers (SAM)$300B');
  });

  it('shows the gap and leaves questions to universal search', () => {
    show();
    expect(screen.getByText(/Price bothers people most/)).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
