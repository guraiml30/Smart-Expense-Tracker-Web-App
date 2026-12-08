import { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, ComposedChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../lib/api';
import { money, monthLabel, shiftMonth } from '../lib/format';
import { Empty, Kpi } from '../components/ui';
import { useApp } from '../App';

interface Flow { month: string; label: string; income: number; expense: number; net: number }
interface CatRow { name: string; icon: string; color: string; total: number; pct: number; count: number }
interface Summary { monthIncome: number; monthSpend: number; net: number; savingsRate: number | null; avgDailySpend: number; spendChangePct: number | null }

export default function Reports() {
  const { user } = useApp();
  const cur = user.currency;
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [flow, setFlow] = useState<Flow[]>([]);
  const [cats, setCats] = useState<CatRow[]>([]);
  const [income, setIncome] = useState<CatRow[]>([]);
  const [daily, setDaily] = useState<{ day: string; total: number }[]>([]);
  const [merchants, setMerchants] = useState<{ name: string; total: number; count: number }[]>([]);
  const [s, setS] = useState<Summary | null>(null);

  useEffect(() => { api('/reports/cashflow?months=12').then(setFlow); api('/reports/merchants?months=3').then(setMerchants); }, []);
  useEffect(() => {
    api(`/reports/summary?month=${month}`).then(setS);
    api(`/reports/categories?month=${month}`).then(setCats);
    api(`/reports/categories?month=${month}&type=INCOME`).then(setIncome);
    api(`/reports/daily?month=${month}`).then(setDaily);
  }, [month]);

  const tip = (v: number) => money(v, cur);
  const maxDay = Math.max(1, ...daily.map((d) => d.total));
  const isCurrent = month === new Date().toISOString().slice(0, 7);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="flex-1 text-2xl font-bold">Reports</h1>
        <button className="btn-outline" onClick={() => setMonth(shiftMonth(month, -1))}>←</button>
        <span className="w-36 text-center font-medium">{monthLabel(month)}</span>
        <button className="btn-outline" disabled={isCurrent} onClick={() => setMonth(shiftMonth(month, 1))}>→</button>
      </div>

      {s && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi label="Spent" value={money(s.monthSpend, cur)} sub={s.spendChangePct !== null ? `${s.spendChangePct > 0 ? '▲' : '▼'} ${Math.abs(s.spendChangePct)}% vs previous` : undefined} />
          <Kpi label="Earned" value={money(s.monthIncome, cur)} />
          <Kpi label="Net" value={money(s.net, cur)} tone={s.net >= 0 ? 'good' : 'bad'} sub={s.savingsRate !== null ? `${s.savingsRate}% saved` : undefined} />
          <Kpi label="Avg / day" value={money(s.avgDailySpend, cur)} />
        </div>
      )}

      <div className="card p-4">
        <h2 className="mb-2 text-sm font-semibold">Cashflow: last 12 months</h2>
        <div className="h-72">
          <ResponsiveContainer>
            <ComposedChart data={flow} margin={{ left: 0, right: 8 }}>
              <CartesianGrid stroke="#e2e8f0" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 12 }} tickLine={false} axisLine={false} />
              <YAxis tickFormatter={(v) => money(v, cur, { compact: true })} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} width={60} />
              <Tooltip formatter={tip} />
              <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="income" name="Income" fill="#10b981" radius={[4, 4, 0, 0]} />
              <Bar dataKey="expense" name="Expenses" fill="#f43f5e" radius={[4, 4, 0, 0]} />
              <Line dataKey="net" name="Net" stroke="#4f46e5" strokeWidth={2} dot={{ r: 3 }} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card p-4">
          <h2 className="mb-3 text-sm font-semibold">Spending by category</h2>
          {cats.length ? (
            <ul className="space-y-2.5">
              {cats.map((c) => (
                <li key={c.name}>
                  <div className="flex justify-between text-sm"><span>{c.icon} {c.name} <span className="text-xs text-slate-400">· {c.count}</span></span><span className="tabular">{money(c.total, cur)} <span className="text-xs text-slate-400">{c.pct}%</span></span></div>
                  <div className="mt-1 h-2 rounded-full bg-slate-100"><div className="h-2 rounded-full" style={{ width: `${c.pct}%`, background: c.color }} /></div>
                </li>
              ))}
            </ul>
          ) : <Empty>No spending this month.</Empty>}
        </div>
        <div className="space-y-4">
          <div className="card p-4">
            <h2 className="mb-2 text-sm font-semibold">Daily spend</h2>
            <div className="grid grid-cols-7 gap-1">
              {daily.map((d) => (
                <div key={d.day} title={`${d.day}: ${money(d.total, cur)}`} className="flex aspect-square items-center justify-center rounded text-[10px]"
                  style={{ background: d.total ? `rgba(79,70,229,${0.12 + 0.88 * (d.total / maxDay)})` : '#f1f5f9', color: d.total / maxDay > 0.5 ? 'white' : '#475569' }}>
                  {Number(d.day.slice(8))}
                </div>
              ))}
            </div>
            <p className="mt-2 text-xs text-slate-500">Darker = more spent that day.</p>
          </div>
          <div className="card p-4">
            <h2 className="mb-2 text-sm font-semibold">Income sources</h2>
            {income.length ? (
              <div className="h-40">
                <ResponsiveContainer>
                  <PieChart>
                    <Pie data={income} dataKey="total" nameKey="name" outerRadius="90%" label={(e) => e.name}>{income.map((c) => <Cell key={c.name} fill={c.color} />)}</Pie>
                    <Tooltip formatter={tip} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            ) : <Empty>No income recorded this month.</Empty>}
          </div>
        </div>
      </div>

      <div className="card p-4">
        <h2 className="mb-2 text-sm font-semibold">Top merchants (last 3 months)</h2>
        <div className="h-72">
          <ResponsiveContainer>
            <BarChart data={merchants} layout="vertical" margin={{ left: 20, right: 20 }}>
              <CartesianGrid stroke="#e2e8f0" horizontal={false} />
              <XAxis type="number" tickFormatter={(v) => money(v, cur, { compact: true })} tick={{ fontSize: 11 }} />
              <YAxis type="category" dataKey="name" width={130} tick={{ fontSize: 12 }} />
              <Tooltip formatter={tip} />
              <Bar dataKey="total" name="Spent" fill="#6366f1" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
