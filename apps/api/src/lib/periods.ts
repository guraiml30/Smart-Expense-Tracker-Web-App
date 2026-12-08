/** Budget period windows + burn-rate maths (pure, timezone-agnostic UTC). */
export type PeriodKind = 'weekly' | 'monthly';

export function periodWindow(kind: PeriodKind, ref: Date): { start: Date; end: Date } {
  const y = ref.getUTCFullYear();
  const m = ref.getUTCMonth();
  if (kind === 'monthly') return { start: new Date(Date.UTC(y, m, 1)), end: new Date(Date.UTC(y, m + 1, 1)) };
  // ISO weeks start on Monday
  const day = (ref.getUTCDay() + 6) % 7;
  const start = new Date(Date.UTC(y, m, ref.getUTCDate() - day));
  return { start, end: new Date(start.getTime() + 7 * 86_400_000) };
}

export interface BudgetStatus {
  spent: number;
  limit: number;
  pct: number;
  remaining: number;
  /** what you'll have spent by period end at the current daily pace */
  projected: number;
  dailyAllowance: number;
  state: 'ok' | 'warning' | 'exceeded';
}

export function budgetStatus(spent: number, limit: number, window: { start: Date; end: Date }, now: Date, alertPct = 80): BudgetStatus {
  const total = (window.end.getTime() - window.start.getTime()) / 86_400_000;
  const elapsed = Math.min(Math.max((now.getTime() - window.start.getTime()) / 86_400_000, 1), total);
  const left = Math.max(total - elapsed, 0);
  const pct = limit > 0 ? Math.round((spent / limit) * 1000) / 10 : 0;
  const remaining = Math.round((limit - spent) * 100) / 100;
  return {
    spent: Math.round(spent * 100) / 100,
    limit,
    pct,
    remaining,
    projected: Math.round((spent / elapsed) * total * 100) / 100,
    dailyAllowance: left > 0 ? Math.max(Math.round((remaining / left) * 100) / 100, 0) : 0,
    state: pct >= 100 ? 'exceeded' : pct >= alertPct ? 'warning' : 'ok',
  };
}

export function monthKey(d: Date) {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}
