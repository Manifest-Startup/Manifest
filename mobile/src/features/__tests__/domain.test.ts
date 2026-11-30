import type { Idea, PortfolioItem } from '@/core/api/types';

import { documentContent, planProgress } from '../ideas/queries';
import { portfolioTotals } from '../portfolio/queries';

const idea = (patch: Partial<Idea> = {}): Idea => ({
  ideaId: 'i1',
  userId: 'u1',
  title: 'T',
  description: 'D',
  createdAt: '2026-11-29T00:00:00Z',
  pitchDeck: null,
  productRequirementsDocument: null,
  provisionalPatent: null,
  businessModelCanvas: null,
  similarIdeas: null,
  isPublished: false,
  requiredSkills: [],
  ...patch,
});

describe('plan progress', () => {
  it('counts four documents and the canvas', () => {
    expect(planProgress(idea(), [])).toBe(0);
    expect(planProgress(idea({ pitchDeck: '# Deck' }), [])).toBeCloseTo(0.2);
    const canvas = [{ sectionName: 'channels', content: 'Web', contentFormat: 'markdown', needsUserReview: false, lastGeneratedAt: null, lastUserEditAt: null }];
    expect(planProgress(idea({ pitchDeck: 'x', productRequirementsDocument: 'x', provisionalPatent: 'x', similarIdeas: 'x' }), canvas)).toBe(1);
  });

  it('ignores whitespace-only documents', () => {
    expect(documentContent(idea({ pitchDeck: '   ' }), 'pitch_deck')).toBeNull();
  });
});

describe('portfolio totals', () => {
  const item = (id: string, cash: number, sweat: number, status = 'accepted'): PortfolioItem => ({
    investmentId: id,
    ideaId: id,
    ideaTitle: id,
    ideaDescription: null,
    cashAmount: cash,
    sweatEquityValue: sweat,
    equityPercentage: 1,
    status,
    createdAt: '2026-01-01T00:00:00Z',
  });

  it('sums active positions and ranks allocation', () => {
    const totals = portfolioTotals([item('a', 100, 0), item('b', 200, 100), item('c', 999, 0, 'withdrawn')]);
    expect(totals).toMatchObject({ cash: 300, sweat: 100, total: 400, positions: 2 });
    expect(totals.allocation[0].item.investmentId).toBe('b');
    expect(totals.allocation[0].share).toBeCloseTo(0.75);
  });

  it('handles an empty portfolio', () => {
    expect(portfolioTotals([])).toMatchObject({ total: 0, positions: 0, allocation: [] });
  });
});
