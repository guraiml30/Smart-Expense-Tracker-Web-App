const cache = new Map<string, Intl.NumberFormat>();

/** ₹1,23,456 style for INR (Indian grouping), standard grouping elsewhere. */
export function money(amount: number, currency = 'INR', opts: { decimals?: boolean; compact?: boolean } = {}) {
  const key = `${currency}:${opts.decimals}:${opts.compact}`;
  let f = cache.get(key);
  if (!f) {
    f = new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
      style: 'currency',
      currency,
      notation: opts.compact ? 'compact' : 'standard',
      minimumFractionDigits: opts.decimals ? 2 : 0,
      maximumFractionDigits: opts.decimals ? 2 : opts.compact ? 1 : 0,
    });
    cache.set(key, f);
  }
  return f.format(amount);
}

export const fmtDate = (d: string | Date) =>
  new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export const todayISO = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};

export const monthLabel = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
};

export const shiftMonth = (ym: string, delta: number) => {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
};

export const pctClass = (state: 'ok' | 'warning' | 'exceeded') =>
  state === 'exceeded' ? 'bg-rose-500' : state === 'warning' ? 'bg-amber-500' : 'bg-emerald-500';
