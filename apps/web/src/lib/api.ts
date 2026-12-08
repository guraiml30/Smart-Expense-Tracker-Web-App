export type TxnType = 'EXPENSE' | 'INCOME';

export interface User { id: string; email: string; name: string | null; currency: string }
export interface Category { id: string; name: string; type: TxnType; icon?: string | null; color?: string | null; thisMonth?: number; _count?: { txns: number } }
export interface Txn {
  id: string;
  type: TxnType;
  amount: number;
  currency: string;
  amountBase: number;
  fxRate: number;
  description: string | null;
  merchant: string | null;
  categoryId: string | null;
  category: Category | null;
  autoCategory: boolean;
  date: string;
  source: 'manual' | 'csv' | 'ocr' | 'recurring';
}
export interface BudgetStatus { spent: number; limit: number; pct: number; remaining: number; projected: number; dailyAllowance: number; state: 'ok' | 'warning' | 'exceeded' }
export interface Budget {
  id: string;
  categoryId: string | null;
  category: Category | null;
  period: 'weekly' | 'monthly';
  amount: number;
  currency: string;
  alertPct: number;
  baseCurrency: string;
  window: { start: string; end: string };
  status: BudgetStatus;
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Same-origin calls via /api (nginx in Docker, Vite proxy in dev) so the httpOnly cookie is sent. */
export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
  const init: RequestInit = { method: opts.method ?? (opts.body !== undefined || opts.form ? 'POST' : 'GET'), credentials: 'same-origin' };
  if (opts.form) init.body = opts.form;
  else if (opts.body !== undefined) {
    init.body = JSON.stringify(opts.body);
    init.headers = { 'Content-Type': 'application/json' };
  }
  const res = await fetch(`/api${path}`, init);
  if (res.status === 401 && !path.startsWith('/auth/')) {
    window.dispatchEvent(new Event('spendwise:logout'));
  }
  const text = await res.text();
  const data = text ? (() => { try { return JSON.parse(text); } catch { return text; } })() : null;
  if (!res.ok) throw new ApiError(res.status, data?.message ?? res.statusText);
  return data as T;
}

export const qs = (o: Record<string, string | number | undefined | null | false>) => {
  const p = new URLSearchParams();
  Object.entries(o).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '' && v !== false) p.set(k, String(v)); });
  const s = p.toString();
  return s ? `?${s}` : '';
};
