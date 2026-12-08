import { useEffect, useState } from 'react';
import { api, Category, Txn, TxnType } from '../lib/api';
import { money, todayISO } from '../lib/format';
import { useApp } from '../App';

export const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'JPY', 'AUD', 'CAD'];

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4 pt-16" onClick={onClose}>
      <div className={`card w-full ${wide ? 'max-w-3xl' : 'max-w-lg'} p-5 shadow-2xl`} onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold">{title}</h2>
          <button className="btn-ghost" onClick={onClose} aria-label="Close">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function CategoryBadge({ c, auto }: { c: Category | null; auto?: boolean }) {
  if (!c) return <span className="chip bg-slate-100 text-slate-500">Uncategorised</span>;
  return (
    <span className="chip" style={{ background: `${c.color ?? '#94a3b8'}22`, color: c.color ?? '#475569' }} title={auto ? 'Auto-categorised. Change it and SpendWise learns.' : undefined}>
      {c.icon} {c.name}{auto && <span className="opacity-60">✨</span>}
    </span>
  );
}

export function CategorySelect({ value, onChange, type, allowNone = true, className = 'input' }: {
  value: string | null | undefined; onChange: (id: string | null) => void; type?: TxnType; allowNone?: boolean; className?: string;
}) {
  const { categories } = useApp();
  const list = categories.filter((c) => !type || c.type === type);
  return (
    <select className={className} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
      {allowNone && <option value="">{type ? 'Auto-categorise ✨' : 'No category'}</option>}
      {list.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
    </select>
  );
}

export function Amount({ t, base }: { t: Pick<Txn, 'type' | 'amount' | 'currency' | 'amountBase'>; base: string }) {
  const sign = t.type === 'EXPENSE' ? '−' : '+';
  return (
    <div className="text-right tabular">
      <div className={`font-semibold ${t.type === 'INCOME' ? 'text-emerald-600' : 'text-slate-900'}`}>{sign}{money(t.amount, t.currency, { decimals: t.currency !== 'INR' && t.currency !== 'JPY' })}</div>
      {t.currency !== base && <div className="text-[11px] text-slate-400">≈ {money(t.amountBase, base)}</div>}
    </div>
  );
}

export interface TxnDraft {
  id?: string;
  type: TxnType;
  amount: string;
  currency: string;
  date: string;
  description: string;
  categoryId: string | null;
  source?: 'manual' | 'ocr';
}

export const emptyDraft = (currency: string): TxnDraft => ({ type: 'EXPENSE', amount: '', currency, date: todayISO(), description: '', categoryId: null });

/** Add / edit form with a live auto-category hint as you type. */
export function TxnForm({ initial, onSaved, onCancel }: { initial: TxnDraft; onSaved: (t: Txn) => void; onCancel?: () => void }) {
  const [f, setF] = useState<TxnDraft>(initial);
  const [hint, setHint] = useState<{ categoryId: string; category: string; via: string } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (f.categoryId || f.description.trim().length < 3) return setHint(null);
    const t = setTimeout(() => {
      api(`/transactions/suggest?description=${encodeURIComponent(f.description)}&type=${f.type}`).then(setHint).catch(() => setHint(null));
    }, 300);
    return () => clearTimeout(t);
  }, [f.description, f.type, f.categoryId]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = { type: f.type, amount: Number(f.amount), currency: f.currency, date: f.date, description: f.description || undefined, categoryId: f.categoryId, ...(f.id ? {} : { source: f.source ?? 'manual' }) };
      const t = await api<Txn>(f.id ? `/transactions/${f.id}` : '/transactions', { method: f.id ? 'PATCH' : 'POST', body });
      onSaved(t);
      if (!f.id) setF({ ...f, amount: '', description: '', categoryId: null });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-3">
      <div className="grid grid-cols-2 rounded-lg bg-slate-100 p-1 text-sm">
        {(['EXPENSE', 'INCOME'] as const).map((t) => (
          <button type="button" key={t} onClick={() => setF({ ...f, type: t, categoryId: null })}
            className={`rounded-md py-1.5 ${f.type === t ? `bg-white font-semibold shadow-sm ${t === 'INCOME' ? 'text-emerald-700' : 'text-rose-700'}` : 'text-slate-500'}`}>
            {t === 'EXPENSE' ? '− Expense' : '+ Income'}
          </button>
        ))}
      </div>
      <div className="flex gap-2">
        <input className="input text-lg font-semibold" type="number" step="0.01" min="0.01" required placeholder="0.00" autoFocus={!f.id}
          value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
        <select className="input w-28" value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })}>
          {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
        </select>
      </div>
      <input className="input" placeholder="Description (e.g. Swiggy order, Uber to office)" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
      <div className="grid grid-cols-2 gap-2">
        <CategorySelect value={f.categoryId} onChange={(id) => setF({ ...f, categoryId: id })} type={f.type} />
        <input className="input" type="date" required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
      </div>
      {hint && !f.categoryId && (
        <button type="button" className="text-xs text-brand-700 hover:underline" onClick={() => setF({ ...f, categoryId: hint.categoryId })}>
          ✨ Suggested: <b>{hint.category}</b> ({hint.via === 'ml' ? 'learned from your history' : hint.via === 'user-rule' ? 'your rule' : 'merchant match'}). Click to use it.
        </button>
      )}
      {error && <p className="text-sm text-rose-600">{error}</p>}
      <div className="flex justify-end gap-2">
        {onCancel && <button type="button" className="btn-ghost" onClick={onCancel}>Cancel</button>}
        <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : f.id ? 'Save changes' : 'Add transaction'}</button>
      </div>
    </form>
  );
}

export function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: React.ReactNode; tone?: 'good' | 'bad' }) {
  return (
    <div className="card p-4">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`mt-1 text-2xl font-bold tabular ${tone === 'good' ? 'text-emerald-600' : tone === 'bad' ? 'text-rose-600' : ''}`}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">{children}</div>;
}
