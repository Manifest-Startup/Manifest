import type { GuideSession } from '@/core/api/types';
import { parseDate } from '@/design/format';

/** The guide's verdict line for a score out of 100: encouraging, never a guarantee. */
export function verdictFor(score: number | null | undefined): string {
  const s = score ?? 0;
  if (s >= 80) return 'A strong case so far';
  if (s >= 60) return 'Promising, with open questions';
  if (s >= 40) return 'Worth sharpening';
  return 'Early. Keep exploring.';
}

export const isComplete = (session: GuideSession) => session.status === 'complete';

/** The idea's 1–10 ratings, in the order the web app shows them, skipping any not given yet. */
export function ratingsOf(session: GuideSession): { label: string; value: number }[] {
  return [
    { label: 'Market need', value: session.ideaMarketNeed },
    { label: 'Feasibility', value: session.ideaFeasibility },
    { label: 'Defensibility', value: session.ideaDefensibility },
    { label: 'Revenue potential', value: session.ideaRevenuePotential },
  ].filter((r): r is { label: string; value: number } => typeof r.value === 'number');
}

/** What the guide learned about the founder, dropping anything blank. */
export function founderFitOf(session: GuideSession): { label: string; value: string }[] {
  return [
    { label: 'Goals', value: session.userGoals },
    { label: 'Budget', value: session.userBudget },
    { label: 'Timeline', value: session.userTimeline },
  ]
    .map((f) => ({ label: f.label, value: (f.value ?? '').trim() }))
    .filter((f) => f.value.length > 0);
}

/** The idea's latest guide conversation, so the guide picks up where the person left off. */
export function latestFor(ideaId: string, sessions: GuideSession[]): GuideSession | undefined {
  const time = (s: GuideSession) => parseDate(s.updatedAt ?? s.createdAt)?.getTime() ?? 0;
  return sessions.filter((s) => s.ideaId === ideaId).sort((a, b) => time(b) - time(a))[0];
}
