import type { GuideSession } from '@/core/api/types';

import { founderFitOf, isComplete, latestFor, ratingsOf, verdictFor } from '../guide';

const session = (patch: Partial<GuideSession> = {}): GuideSession => ({
  id: 's1',
  ideaId: 'i1',
  status: 'in_progress',
  transcript: [],
  turnCount: 0,
  qualificationScore: null,
  qualificationExplanation: null,
  ideaMarketNeed: null,
  ideaFeasibility: null,
  ideaDefensibility: null,
  ideaRevenuePotential: null,
  ideaTargetCustomer: null,
  ideaRisks: null,
  ideaCompetition: null,
  userGoals: null,
  userBudget: null,
  userTimeline: null,
  createdAt: '2026-12-01T10:00:00Z',
  updatedAt: null,
  ...patch,
});

describe('idea guide', () => {
  it.each([
    [92, 'A strong case so far'],
    [80, 'A strong case so far'],
    [65, 'Promising, with open questions'],
    [40, 'Worth sharpening'],
    [12, 'Early. Keep exploring.'],
    [null, 'Early. Keep exploring.'],
  ])('verdict for %p', (score, verdict) => {
    expect(verdictFor(score)).toBe(verdict);
  });

  it('is complete only when the server says so', () => {
    expect(isComplete(session({ status: 'complete' }))).toBe(true);
    expect(isComplete(session({ status: 'in_progress', qualificationScore: 70 }))).toBe(false);
  });

  it('lists only the ratings given', () => {
    expect(ratingsOf(session({ ideaMarketNeed: 8, ideaRevenuePotential: 0 }))).toEqual([
      { label: 'Market need', value: 8 },
      { label: 'Revenue potential', value: 0 },
    ]);
  });

  it('drops blank founder-fit answers', () => {
    expect(founderFitOf(session({ userGoals: ' Validate demand ', userBudget: '  ', userTimeline: null }))).toEqual([
      { label: 'Goals', value: 'Validate demand' },
    ]);
  });

  it('resumes the most recent conversation for the idea', () => {
    const older = session({ id: 'old', updatedAt: '2026-12-02T10:00:00Z' });
    const newer = session({ id: 'new', updatedAt: '2026-12-05T10:00:00Z' });
    const other = session({ id: 'other', ideaId: 'i2', updatedAt: '2026-12-09T10:00:00Z' });
    expect(latestFor('i1', [older, other, newer])?.id).toBe('new');
    expect(latestFor('i3', [older])).toBeUndefined();
  });
});
