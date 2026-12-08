import { useCallback, useEffect, useState } from 'react';
import { api, Category, TxnType } from '../lib/api';
import { fmtDate, money, todayISO } from '../lib/format';
import { CategorySelect, CURRENCIES, Empty, Modal } from '../components/ui';
import { useApp } from '../App';

interface Rule {
  id: string; type: TxnType; pattern: string; schedule: string; amount: number; currency: string; description: string | null;
  categoryId: string | null; category: Category | null; nextRun: string; lastRun: string | null; active: boolean; _count: { txns: number };
}

const DAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];

/** Friendly pattern builder → "monthly:1", "weekly:MON", "yearly:03-15", "daily". */
function PatternPicker({ value, onChange }: { value: string; onChange: (p: string) => void }) {
  const [kind, arg] = value.split(':');
  return (
    <div className="grid grid-cols-2 gap-2">
      <select className="input" value={kind} onChange={(e) => onChange({ daily: 'daily', weekly: 'weekly:MON', monthly: 'monthly:1', yearly: 'yearly:01-01' }[e.target.value]!)}>
        <option value="monthly">Monthly</option><option value="weekly">Weekly</option><option value="yearly">Yearly</option><option value="daily">Daily</option>
      </select>
      {kind === 'monthly' && (
        <select className="input" value={arg} onChange={(e) => onChange(`monthly:${e.target.value}`)}>
          {Array.from({ length: 28 }, (_, i) => <option key={i} value={i + 1}>on day {i + 1}</option>)}
          <option value="last">on the last day</option>
        </select>
      )}
      {kind === 'weekly' && (
        <select className="input" value={arg} onChange={(e) => onChange(`weekly:${e.target.value}`)}>{DAYS.map((d) => <option key={d} value={d}>every {d.charAt(0)}{d.slice(1).toLowerCase()}</option>)}</select>
      )}
      {kind === 'yearly' && <input className="input" type="date" value={`2026-${arg}`} onChange={(e) => onChange(`yearly:${e.target.value.slice(5)}`)} />}
    </div>
  );
}

export default function Recurring() {
  const { user } = useApp();
  const cur = user.currency;
  const [rules, setRules] = useState<Rule[]>([]);
  const [form, setForm] = useState<{ type: TxnType; pattern: string; amount: string; currency: string; description: string; categoryId: string | null; startOn: string } | null>(null);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(() => api<Rule[]>('/recurring').then(setRules), []);
  useEffect(() => { load(); }, [load]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await api('/recurring', { body: { ...form, amount: Number(form!.amount), description: form!.description || undefined } });
      setForm(null);
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const monthly = rules.filter((r) => r.active && r.pattern.startsWith('monthly'));
  const fixedOut = monthly.filter((r) => r.type === 'EXPENSE').length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><h1 className="text-2xl font-bold">Recurring</h1><p className="text-sm text-slate-500">Rent, salary, subscriptions… recorded automatically every morning at 6:00.</p></div>
        <div className="flex gap-2">
          <button className="btn-outline" onClick={async () => { const r = await api('/recurring/process', { method: 'POST' }); setMsg(`Processed ${r.rules} due rule(s), ${r.created} transaction(s) added`); load(); }}>Run due now</button>
          <button className="btn-primary" onClick={() => setForm({ type: 'EXPENSE', pattern: 'monthly:1', amount: '', currency: cur, description: '', categoryId: null, startOn: todayISO() })}>+ New rule</button>
        </div>
      </div>
      {msg && <p className="rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-800">{msg}</p>}
      {fixedOut > 0 && <p className="text-sm text-slate-600">{fixedOut} fixed monthly expense{fixedOut > 1 ? 's' : ''} active.</p>}

      <div className="card divide-y divide-slate-100">
        {rules.map((r) => (
          <div key={r.id} className={`flex flex-wrap items-center gap-3 px-4 py-3 ${r.active ? '' : 'opacity-50'}`}>
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-lg">{r.category?.icon ?? '🔁'}</span>
            <div className="min-w-0 flex-1">
              <div className="font-medium">{r.description ?? 'Recurring'}</div>
              <div className="text-xs text-slate-500">{r.schedule} · next {fmtDate(r.nextRun)} · {r._count.txns} booked so far</div>
            </div>
            <div className={`text-right font-semibold tabular ${r.type === 'INCOME' ? 'text-emerald-600' : ''}`}>{r.type === 'INCOME' ? '+' : '−'}{money(r.amount, r.currency)}</div>
            <div className="flex gap-1">
              <button className="btn-ghost text-xs" title="Book one now" onClick={() => api(`/recurring/${r.id}/run`, { method: 'POST' }).then(() => { setMsg(`Booked "${r.description}" for today`); load(); })}>▶ Now</button>
              <button className="btn-ghost text-xs" onClick={() => api(`/recurring/${r.id}`, { method: 'PATCH', body: { active: !r.active } }).then(load)}>{r.active ? '⏸ Pause' : '▶ Resume'}</button>
              <button className="btn-ghost text-xs text-rose-600" onClick={() => confirm('Delete this rule? Past transactions are kept.') && api(`/recurring/${r.id}`, { method: 'DELETE' }).then(load)}>✕</button>
            </div>
          </div>
        ))}
        {!rules.length && <div className="p-6"><Empty>No recurring rules yet. Add your rent or a subscription.</Empty></div>}
      </div>

      {form && (
        <Modal title="New recurring rule" onClose={() => setForm(null)}>
          <form onSubmit={save} className="space-y-3">
            <div className="grid grid-cols-2 rounded-lg bg-slate-100 p-1 text-sm">
              {(['EXPENSE', 'INCOME'] as const).map((t) => (
                <button type="button" key={t} onClick={() => setForm({ ...form, type: t, categoryId: null })} className={`rounded-md py-1.5 ${form.type === t ? 'bg-white font-semibold shadow-sm' : 'text-slate-500'}`}>{t === 'EXPENSE' ? 'Expense' : 'Income'}</button>
              ))}
            </div>
            <input className="input" placeholder="Description (e.g. House rent, Netflix)" required value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            <div className="flex gap-2">
              <input className="input" type="number" min="0.01" step="0.01" placeholder="Amount" required value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
              <select className="input w-28" value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select>
            </div>
            <div><label className="label">Repeats</label><PatternPicker value={form.pattern} onChange={(p) => setForm({ ...form, pattern: p })} /></div>
            <div className="grid grid-cols-2 gap-2">
              <div><label className="label">Category</label><CategorySelect value={form.categoryId} onChange={(id) => setForm({ ...form, categoryId: id })} type={form.type} /></div>
              <div><label className="label">Starting from</label><input className="input" type="date" value={form.startOn} onChange={(e) => setForm({ ...form, startOn: e.target.value })} /></div>
            </div>
            {error && <p className="text-sm text-rose-600">{error}</p>}
            <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={() => setForm(null)}>Cancel</button><button className="btn-primary">Save rule</button></div>
          </form>
        </Modal>
      )}
    </div>
  );
}
