/**
 * Recurrence patterns (deliberately simpler and safer than cron for money):
 *   daily · weekly:MON · monthly:1 (1–31; 31 or "last" = last day of month) · yearly:03-15
 * All dates are handled as calendar days in UTC to avoid DST/timezone drift.
 */
const DOW = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
export const PATTERN_RE = /^(daily|weekly:(SUN|MON|TUE|WED|THU|FRI|SAT)|monthly:([1-9]|[12]\d|3[01]|last)|yearly:(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01]))$/;

export function isValidPattern(p: string) {
  return PATTERN_RE.test(p);
}

const utcDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();

/** First occurrence strictly after `after` (or on/after when inclusive). */
export function nextOccurrence(pattern: string, after: Date, inclusive = false): Date {
  if (!isValidPattern(pattern)) throw new Error(`Invalid pattern "${pattern}"`);
  const base = utcDay(after);
  const ok = (d: Date) => (inclusive ? d >= base : d > base);
  const [kind, arg] = pattern.split(':');

  if (kind === 'daily') {
    return inclusive ? base : new Date(base.getTime() + 86_400_000);
  }
  if (kind === 'weekly') {
    const target = DOW.indexOf(arg);
    for (let i = 0; i <= 7; i++) {
      const d = new Date(base.getTime() + i * 86_400_000);
      if (d.getUTCDay() === target && ok(d)) return d;
    }
  }
  if (kind === 'monthly') {
    for (let k = 0; k < 3; k++) {
      const y = base.getUTCFullYear();
      const m = base.getUTCMonth() + k;
      const dim = daysInMonth(y, m);
      const day = arg === 'last' ? dim : Math.min(Number(arg), dim);
      const d = new Date(Date.UTC(y, m, day));
      if (ok(d)) return d;
    }
  }
  if (kind === 'yearly') {
    const [mm, dd] = arg.split('-').map(Number);
    for (let k = 0; k < 2; k++) {
      const y = base.getUTCFullYear() + k;
      const d = new Date(Date.UTC(y, mm - 1, Math.min(dd, daysInMonth(y, mm - 1))));
      if (ok(d)) return d;
    }
  }
  throw new Error(`Could not compute next date for ${pattern}`);
}

/** Every occurrence from nextRun up to and including `now` (handles missed runs while the server was off). */
export function dueOccurrences(pattern: string, nextRun: Date, now: Date, max = 60): Date[] {
  const out: Date[] = [];
  let d = utcDay(nextRun);
  while (d <= now && out.length < max) {
    out.push(d);
    d = nextOccurrence(pattern, d);
  }
  return out;
}

export function describePattern(p: string): string {
  const [kind, arg] = p.split(':');
  if (kind === 'daily') return 'Every day';
  if (kind === 'weekly') return `Every ${arg.charAt(0)}${arg.slice(1).toLowerCase()}`;
  if (kind === 'monthly') return arg === 'last' || arg === '31' ? 'Last day of every month' : `Day ${arg} of every month`;
  if (kind === 'yearly') {
    const [mm, dd] = arg.split('-').map(Number);
    return `Every year on ${new Date(Date.UTC(2000, mm - 1, dd)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}`;
  }
  return p;
}
