import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Area, AreaChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api, Budget, Txn } from '../lib/api';
import { fmtDate, money, pctClass } from '../lib/format';
import { Amount, CategoryBadge, Empty, emptyDraft, Kpi, Modal, TxnForm } from '../components/ui';
import { useApp } from '../App';

interface Summary {
  currency: string; monthIncome: number; monthSpend: number; net: number; savingsRate: number | null; avgDailySpend: number;
  spendChangePct: number | null; topCategory: { name: string; icon: string; amount: number } | null; txnCount: number;
}
interface Flow { month: string; label: string; income: number; expense: number; net: number }
interface CatRow { categoryId: string | null; name: string; icon: string; color: string; total: number; pct: number }

export default function Dashboard() {
  const { user } = useApp();
  const cur = user.currency;
  const [s, setS] = useState<Summary | null>(null);
  const [flow, setFlow] = useState<Flow[]>([]);
  const [cats, setCats] = useState<CatRow[]>([]);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [recent, setRecent] = useState<Txn[]>([]);
  const [adding, setAdding] = useState(false);

  const load = useCallback(() => {
    api<Summary>('/reports/summary').then(setS);
    api<Flow[]>('/reports/cashflow?months=6').then(setFlow);
    api<CatRow[]>('/reports/categories').then(setCats);
    api<Budget[]>('/budgets').then(setBudgets);
    api<{ items: Txn[] }>('/transactions?size=8').then((r) => setRecent(r.items));
  }, []);
  useEffect(() => { load(); }, [load]);

  const tip = (v: number) => money(v, cur);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Hi {user.name?.split(' ')[0] ?? 'there'} 👋</h1>
          <p className="text-sm text-slate-500">Here's your money this month.</p>
        </div>
        <button className="btn-primary" onClick={() => setAdding(true)}>+ Add transaction</button>
      </div>

      {s && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi label="Spent this month" value={money(s.monthSpend, cur)}
            sub={s.spendChangePct === null ? `${money(s.avgDailySpend, cur)}/day` : <span className={s.spendChangePct > 0 ? 'text-rose-600' : 'text-emerald-600'}>{s.spendChangePct > 0 ? '▲' : '▼'} {Math.abs(s.spendChangePct)}% vs last month</span>} />
          <Kpi label="Income" value={money(s.monthIncome, cur)} sub={`${s.txnCount} transactions`} />
          <Kpi label="Net savings" value={money(s.net, cur)} tone={s.net >= 0 ? 'good' : 'bad'} sub={s.savingsRate !== null ? `${s.savingsRate}% savings rate` : 'no income yet'} />
          <Kpi label="Top category" value={s.topCategory ? `${s.topCategory.icon} ${s.topCategory.name}` : '—'} sub={s.topCategory ? money(s.topCategory.amount, cur) : undefined} />
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-5">
        <div className="card p-4 lg:col-span-3">
          <h2 className="mb-2 text-sm font-semibold">Cashflow (6 months)</h2>
          <div className="h-64">
            <ResponsiveContainer>
              <AreaChart data={flow} margin={{ left: 0, right: 8 }}>
                <defs>
                  <linearGradient id="inc" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#10b981" stopOpacity={0.35} /><stop offset="100%" stopColor="#10b981" stopOpacity={0} /></linearGradient>
                  <linearGradient id="exp" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#f43f5e" stopOpacity={0.3} /><stop offset="100%" stopColor="#f43f5e" stopOpacity={0} /></linearGradient>
                </defs>
                <CartesianGrid stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 12 }} tickLine={false} axisLine={false} />
                <YAxis tickFormatter={(v) => money(v, cur, { compact: true })} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} width={60} />
                <Tooltip formatter={tip} />
                <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                <Area type="monotone" dataKey="income" name="Income" stroke="#10b981" fill="url(#inc)" strokeWidth={2} />
                <Area type="monotone" dataKey="expense" name="Expenses" stroke="#f43f5e" fill="url(#exp)" strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="card p-4 lg:col-span-2">
          <h2 className="mb-2 text-sm font-semibold">Where it went (this month)</h2>
          {cats.length ? (
            <div className="flex items-center gap-2">
              <div className="h-52 w-1/2">
                <ResponsiveContainer>
                  <PieChart>
                    <Pie data={cats} dataKey="total" nameKey="name" innerRadius="55%" outerRadius="90%" paddingAngle={2}>
                      {cats.map((c) => <Cell key={c.name} fill={c.color} />)}
                    </Pie>
                    <Tooltip formatter={tip} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <ul className="w-1/2 space-y-1.5 text-xs">
                {cats.slice(0, 7).map((c) => (
                  <li key={c.name} className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: c.color }} />
                    <span className="flex-1 truncate">{c.icon} {c.name}</span>
                    <span className="tabular text-slate-500">{c.pct}%</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : <Empty>No expenses this month yet.</Empty>}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <div className="card p-4 lg:col-span-2">
          <div className="mb-3 flex items-center justify-between"><h2 className="text-sm font-semibold">Budget burn</h2><Link to="/budgets" className="text-xs text-brand-600 hover:underline">Manage</Link></div>
          <ul className="space-y-3">
            {budgets.map((b) => (
              <li key={b.id}>
                <div className="flex justify-between text-sm">
                  <span>{b.category ? `${b.category.icon} ${b.category.name}` : '💰 Overall'} <span className="text-xs text-slate-400">{b.period}</span></span>
                  <span className="tabular text-slate-600">{money(b.status.spent, cur)} / {money(b.status.limit, cur)}</span>
                </div>
                <div className="mt-1 h-2 rounded-full bg-slate-100"><div className={`h-2 rounded-full ${pctClass(b.status.state)}`} style={{ width: `${Math.min(b.status.pct, 100)}%` }} /></div>
              </li>
            ))}
            {!budgets.length && <Empty>No budgets yet. <Link to="/budgets" className="text-brand-600 underline">Create one</Link>.</Empty>}
          </ul>
        </div>
        <div className="card p-4 lg:col-span-3">
          <div className="mb-2 flex items-center justify-between"><h2 className="text-sm font-semibold">Recent transactions</h2><Link to="/transactions" className="text-xs text-brand-600 hover:underline">See all</Link></div>
          <ul className="divide-y divide-slate-100">
            {recent.map((t) => (
              <li key={t.id} className="flex items-center gap-3 py-2.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-lg">{t.category?.icon ?? '❔'}</span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{t.description ?? '(no description)'}</div>
                  <div className="flex items-center gap-2 text-xs text-slate-500">{fmtDate(t.date)} <CategoryBadge c={t.category} auto={t.autoCategory} /></div>
                </div>
                <Amount t={t} base={cur} />
              </li>
            ))}
            {!recent.length && <Empty>No transactions yet. Add one or import a statement.</Empty>}
          </ul>
        </div>
      </div>

      {adding && (
        <Modal title="Add transaction" onClose={() => setAdding(false)}>
          <TxnForm initial={emptyDraft(cur)} onSaved={() => { setAdding(false); load(); }} onCancel={() => setAdding(false)} />
        </Modal>
      )}
    </div>
  );
}
