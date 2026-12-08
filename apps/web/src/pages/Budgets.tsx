import { useCallback, useEffect, useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api, Budget } from '../lib/api';
import { money, pctClass } from '../lib/format';
import { CURRENCIES, Empty, Modal } from '../components/ui';
import { useApp } from '../App';

export default function Budgets() {
  const { user, categories } = useApp();
  const cur = user.currency;
  const [list, setList] = useState<Budget[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [burn, setBurn] = useState<{ day: string; actual: number | null; ideal: number }[]>([]);
  const [form, setForm] = useState<{ id?: string; categoryId: string | null; period: 'monthly' | 'weekly'; amount: string; currency: string; alertPct: number } | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(() => api<Budget[]>('/budgets').then(setList), []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (open) api(`/budgets/${open}/burn`).then(setBurn); }, [open]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const body = { period: form!.period, amount: Number(form!.amount), currency: form!.currency, alertPct: form!.alertPct, ...(form!.id ? {} : { categoryId: form!.categoryId }) };
      await api(form!.id ? `/budgets/${form!.id}` : '/budgets', { method: form!.id ? 'PATCH' : 'POST', body });
      setForm(null);
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const selected = list.find((b) => b.id === open);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div><h1 className="text-2xl font-bold">Budgets</h1><p className="text-sm text-slate-500">You'll get a notification when a budget reaches its alert level.</p></div>
        <button className="btn-primary" onClick={() => setForm({ categoryId: null, period: 'monthly', amount: '', currency: cur, alertPct: 80 })}>+ New budget</button>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {list.map((b) => (
          <button key={b.id} onClick={() => setOpen(b.id === open ? null : b.id)} className={`card p-5 text-left transition hover:shadow-md ${open === b.id ? 'ring-2 ring-brand-200' : ''}`}>
            <div className="flex items-start justify-between">
              <div>
                <div className="font-semibold">{b.category ? `${b.category.icon} ${b.category.name}` : '💰 Overall spending'}</div>
                <div className="text-xs text-slate-500 capitalize">{b.period} · alert at {b.alertPct}%</div>
              </div>
              <span className={`chip ${b.status.state === 'exceeded' ? 'bg-rose-100 text-rose-700' : b.status.state === 'warning' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-700'}`}>
                {b.status.state === 'exceeded' ? 'Over budget' : b.status.state === 'warning' ? 'Careful' : 'On track'}
              </span>
            </div>
            <div className="mt-4 flex items-end justify-between">
              <div className="text-2xl font-bold tabular">{money(b.status.spent, cur)}</div>
              <div className="text-sm text-slate-500">of {money(b.status.limit, cur)}</div>
            </div>
            <div className="mt-2 h-2.5 rounded-full bg-slate-100"><div className={`h-2.5 rounded-full ${pctClass(b.status.state)}`} style={{ width: `${Math.min(b.status.pct, 100)}%` }} /></div>
            <div className="mt-2 grid grid-cols-3 gap-2 text-xs text-slate-500">
              <div><div className="font-medium text-slate-700 tabular">{b.status.pct}%</div>used</div>
              <div><div className={`font-medium tabular ${b.status.remaining < 0 ? 'text-rose-600' : 'text-slate-700'}`}>{money(b.status.remaining, cur)}</div>left</div>
              <div><div className="font-medium text-slate-700 tabular">{money(b.status.dailyAllowance, cur)}</div>per day left</div>
            </div>
            {b.status.projected > b.status.limit && b.status.state !== 'exceeded' && (
              <p className="mt-2 text-xs text-amber-700">At this pace you'll spend ~{money(b.status.projected, cur)} by period end.</p>
            )}
          </button>
        ))}
      </div>
      {!list.length && <Empty>No budgets yet. Start with an overall monthly budget, then add one for your biggest category.</Empty>}

      {selected && (
        <div className="card p-4">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold">Burn-down: {selected.category?.name ?? 'Overall'} (actual vs ideal pace)</h2>
            <div className="flex gap-2">
              <button className="btn-ghost" onClick={() => setForm({ id: selected.id, categoryId: selected.categoryId, period: selected.period, amount: String(selected.amount), currency: selected.currency, alertPct: selected.alertPct })}>Edit</button>
              <button className="btn-danger" onClick={() => confirm('Delete this budget?') && api(`/budgets/${selected.id}`, { method: 'DELETE' }).then(() => { setOpen(null); load(); })}>Delete</button>
            </div>
          </div>
          <div className="h-64">
            <ResponsiveContainer>
              <LineChart data={burn} margin={{ left: 0, right: 8 }}>
                <CartesianGrid stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="day" tickFormatter={(d) => d.slice(8)} tick={{ fontSize: 11 }} />
                <YAxis tickFormatter={(v) => money(v, cur, { compact: true })} tick={{ fontSize: 11 }} width={60} />
                <Tooltip formatter={(v: number) => money(v, cur)} />
                <Line dataKey="ideal" name="Ideal pace" stroke="#94a3b8" strokeDasharray="5 5" dot={false} />
                <Line dataKey="actual" name="Actual" stroke="#4f46e5" strokeWidth={2.5} dot={false} connectNulls={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {form && (
        <Modal title={form.id ? 'Edit budget' : 'New budget'} onClose={() => setForm(null)}>
          <form onSubmit={save} className="space-y-3">
            {!form.id && (
              <div><label className="label">Category</label>
                <select className="input" value={form.categoryId ?? ''} onChange={(e) => setForm({ ...form, categoryId: e.target.value || null })}>
                  <option value="">💰 Overall (all expenses)</option>
                  {categories.filter((c) => c.type === 'EXPENSE').map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
                </select>
              </div>
            )}
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2"><label className="label">Limit</label><input className="input" type="number" min="1" step="1" required value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></div>
              <div><label className="label">Currency</label><select className="input" value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select></div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div><label className="label">Period</label><select className="input" value={form.period} onChange={(e) => setForm({ ...form, period: e.target.value as 'monthly' | 'weekly' })}><option value="monthly">Monthly</option><option value="weekly">Weekly</option></select></div>
              <div><label className="label">Alert at</label><select className="input" value={form.alertPct} onChange={(e) => setForm({ ...form, alertPct: Number(e.target.value) })}>{[50, 70, 80, 90, 100].map((p) => <option key={p} value={p}>{p}%</option>)}</select></div>
            </div>
            {error && <p className="text-sm text-rose-600">{error}</p>}
            <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={() => setForm(null)}>Cancel</button><button className="btn-primary">Save budget</button></div>
          </form>
        </Modal>
      )}
    </div>
  );
}
