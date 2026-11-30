/** Formatting helpers shared by every screen. */

/** Parses ISO 8601 with or without fractional seconds or a zone; naive timestamps are UTC. */
export function parseDate(raw: string | null | undefined): Date | null {
  if (!raw) return null;
  let value = raw.trim().replace(' ', 'T');
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(value)) value += 'Z';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** "now", "5m", "3h", "Yesterday", "Mon", "Mar 4", "Mar 4, 2024". */
export function relativeTime(raw: string | null | undefined, now = new Date()): string {
  const date = parseDate(raw);
  if (!date) return '';
  const seconds = Math.max(0, (now.getTime() - date.getTime()) / 1000);
  if (seconds < 60) return 'now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86_400 && date.getDate() === now.getDate()) return `${Math.floor(seconds / 3600)}h`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  if (seconds < 6 * 86_400) return date.toLocaleDateString('en-US', { weekday: 'short' });
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString('en-US', sameYear ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
}

export function longDate(raw: string | null | undefined): string {
  const date = parseDate(raw);
  return date ? date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) : '';
}

export function currency(value: number, compact = false): string {
  const useCompact = compact && Math.abs(value) >= 10_000;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    notation: useCompact ? 'compact' : 'standard',
    maximumFractionDigits: useCompact ? 1 : Math.abs(value) >= 1000 || compact ? 0 : 2,
  }).format(value);
}

export function percent(value: number): string {
  return `${value.toLocaleString('en-US', { maximumFractionDigits: value < 10 ? 2 : 1 })}%`;
}

export function compactNumber(value: number): string {
  return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
}

/** Time-of-day greeting for the Ideas hero. */
export function greeting(now = new Date()): string {
  const hour = now.getHours();
  if (hour < 5) return 'Working late';
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

export function displayName(user: { firstName?: string | null; lastName?: string | null; username?: string | null; email: string } | null): string {
  if (!user) return '';
  const name = [user.firstName, user.lastName].map((part) => part?.trim()).filter(Boolean).join(' ');
  if (name) return name;
  if (user.username?.trim()) return user.username.trim();
  return user.email.split('@')[0];
}
