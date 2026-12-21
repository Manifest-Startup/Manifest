import type { CostDashboard, Memory } from '@/core/api/types';

import { groupMemories, kindTitle, spendTone, usd } from '../workspace';

const memory = (id: string, text: string, ideaTitle: string | null, kind = 'fact'): Memory => ({
  id,
  text,
  kind,
  ideaId: ideaTitle ? `idea-${ideaTitle}` : null,
  ideaTitle,
  source: 'claude',
  createdAt: null,
  updatedAt: null,
});

const dashboard = (warnLevel: string, paused = false): CostDashboard => ({
  remainingUsd: 5,
  pctOfCap: 50,
  warnLevel,
  limits: { monthlyVariableCapUsd: 10, paused, currency: 'USD' },
  spend: { totalBillableUsd: 5, eventCount: 3, byAgentKind: [] },
});

describe('workspace', () => {
  it('groups memories by idea with About you first', () => {
    const groups = groupMemories([
      memory('1', 'Targets indie founders', 'Zeta'),
      memory('2', 'Prefers short answers', null, 'preference'),
      memory('3', 'Free for self-hosting', 'Alpha', 'decision'),
    ]);
    expect(groups.map((g) => g.title)).toEqual(['About you', 'Alpha', 'Zeta']);
  });

  it('searches text, idea and kind', () => {
    const list = [memory('1', 'Targets indie founders', 'Zeta'), memory('2', 'Pricing is freemium', 'Alpha', 'decision')];
    expect(groupMemories(list, 'zeta').flatMap((g) => g.data.map((m) => m.id))).toEqual(['1']);
    expect(groupMemories(list, 'DECISION').flatMap((g) => g.data.map((m) => m.id))).toEqual(['2']);
  });

  it('names memory kinds for people', () => {
    expect(kindTitle('question')).toBe('Open question');
    expect(kindTitle('milestone')).toBe('Milestone');
  });

  it('formats dollars', () => {
    expect(usd(3.456)).toBe('$3.46');
    expect(usd(250)).toBe('$250');
    expect(usd(null)).toBe('$0.00');
  });

  it.each([
    ['ok', false, 'accent'],
    ['elevated', false, 'warning'],
    ['critical', false, 'danger'],
    ['over', false, 'danger'],
    ['ok', true, 'danger'],
  ] as const)('spend tone for %s (paused %s)', (level, paused, tone) => {
    expect(spendTone(dashboard(level, paused))).toBe(tone);
  });
});
