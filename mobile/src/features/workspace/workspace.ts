import type { CostDashboard, Memory } from '@/core/api/types';

/** Server text limit for one memory. */
export const MEMORY_LIMIT = 500;

const KIND_TITLES: Record<string, string> = {
  fact: 'Fact',
  decision: 'Decision',
  preference: 'Preference',
  person: 'Person',
  plan: 'Plan',
  question: 'Open question',
};

export const kindTitle = (kind: string) => KIND_TITLES[kind] ?? kind.charAt(0).toUpperCase() + kind.slice(1);

const ABOUT_YOU = 'About you';

/** Memories grouped by idea, with what's about the person first. */
export function groupMemories(list: Memory[], query = ''): { title: string; data: Memory[] }[] {
  const q = query.trim().toLowerCase();
  const matches = q ? list.filter((m) => `${m.text} ${m.ideaTitle ?? ''} ${m.kind}`.toLowerCase().includes(q)) : list;
  const groups = new Map<string, Memory[]>();
  for (const m of matches) {
    const title = m.ideaTitle?.trim() || ABOUT_YOU;
    groups.set(title, [...(groups.get(title) ?? []), m]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a === ABOUT_YOU ? -1 : b === ABOUT_YOU ? 1 : a.localeCompare(b)))
    .map(([title, data]) => ({ title, data }));
}

export const CAP_CHOICES = [5, 10, 20, 50, 100, 250] as const;

export const usd = (value: number | null | undefined) => {
  const v = value ?? 0;
  return `$${v.toFixed(v >= 100 ? 0 : 2)}`;
};

/** Which colour the spend bar takes: calm, a caution, or a stop. */
export function spendTone(dashboard: CostDashboard): 'accent' | 'warning' | 'danger' {
  if (dashboard.limits.paused || dashboard.warnLevel === 'over' || dashboard.warnLevel === 'critical') return 'danger';
  if (dashboard.warnLevel === 'elevated') return 'warning';
  return 'accent';
}
