import React, { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { NO_FOCUS, SourceList, SourceSummary, asSentence, quotesBySource, type Focus } from 'features/ideas/components/SimilarSources';
import type { LandscapeItem, LandscapeParagraph } from 'features/core/apollo/operationTypes';

const items: LandscapeItem[] = [
  { kind: 'product', title: 'Planner – meal plans from your pantry', source: 'Hacker News', url: 'https://a.example', snippet: null, year: 2024, metric: '747 points', ideaId: null },
  { kind: 'research', title: 'Food waste study', source: 'OpenAlex', url: 'https://b.example', snippet: 'Shopping frequency drives food waste.', year: 2025, metric: null, ideaId: null },
];
const summary: LandscapeParagraph[] = [
  { lead: 'Already out there', sentences: [{ text: 'Planner builds plans from the pantry', citations: [1], quote: 'meal plans from your pantry' }] },
  { lead: 'What research shows', sentences: [{ text: 'Shopping often drives waste', citations: [2], quote: 'Shopping frequency drives food waste' }] },
];

const Panel = () => {
  const [focus, setFocus] = useState<Focus>(NO_FOCUS);
  return (
    <MemoryRouter>
      <SourceSummary paragraphs={summary} items={items} focus={focus} onFocus={setFocus} />
      <SourceList items={items} quotes={quotesBySource(summary)} focus={focus} onFocus={setFocus} />
    </MemoryRouter>
  );
};

describe('SourceSummary', () => {
  it('links each citation to its page and marks the quoted words in the source', () => {
    const { container } = render(<Panel />);
    expect(screen.getByText('Already out there.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Source 1:/ })).toHaveAttribute('href', 'https://a.example');
    const marks = Array.from(container.querySelectorAll('.manifest-source-list mark')).map((m) => m.textContent);
    expect(marks).toEqual(['meal plans from your pantry', 'Shopping frequency drives food waste']);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('lights the sentence and its source together and previews the cited page', () => {
    const { container } = render(<Panel />);
    fireEvent.mouseEnter(screen.getByRole('link', { name: /Source 2:/ }));
    const lit = container.querySelectorAll('[data-lit]');
    expect(Array.from(lit).map((el) => el.className)).toEqual(['manifest-summary-sentence', 'manifest-source']);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Food waste study');
  });
});

describe('asSentence', () => {
  it('ends with one full stop, never after an ellipsis, question or quote that already ends one', () => {
    expect(asSentence('Revenue grew 13%')).toBe('Revenue grew 13%.');
    expect(asSentence('Already ends.')).toBe('Already ends.');
    expect(asSentence('Reduce hypoglycemia in older…')).toBe('Reduce hypoglycemia in older…');
    expect(asSentence('“Is this a waste of time?”')).toBe('“Is this a waste of time?”');
  });
});
