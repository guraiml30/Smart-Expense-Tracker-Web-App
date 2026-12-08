/**
 * Currency conversion. Rates are "units of currency per 1 USD", so any pair converts via USD:
 *   amount_in_B = amount_in_A / rate[A] * rate[B]
 * Static fallbacks keep the app working offline; the worker refreshes them daily from a free feed.
 */
export const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'JPY', 'AUD', 'CAD'] as const;
export type Currency = (typeof CURRENCIES)[number];

export const FALLBACK_RATES: Record<string, number> = {
  USD: 1,
  INR: 84.5,
  EUR: 0.93,
  GBP: 0.79,
  AED: 3.6725,
  SGD: 1.35,
  JPY: 151,
  AUD: 1.53,
  CAD: 1.39,
};

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function fxRate(from: string, to: string, rates: Record<string, number> = FALLBACK_RATES): number {
  if (from === to) return 1;
  const a = rates[from];
  const b = rates[to];
  if (!a || !b) throw new Error(`No FX rate for ${from}->${to}`);
  return b / a;
}

export function convert(amount: number, from: string, to: string, rates?: Record<string, number>) {
  const rate = fxRate(from, to, rates);
  return { rate: Math.round(rate * 1e8) / 1e8, amount: round2(amount * rate) };
}
