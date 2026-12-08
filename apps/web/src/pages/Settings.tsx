import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { money } from '../lib/format';
import { CategorySelect, CURRENCIES } from '../components/ui';
import { useApp } from '../App';

interface Rule { id: string; keyword: string; category: { name: string; icon: string } }

export default function Settings() {
  const { user, setUser, categories, reloadCategories } = useApp();
  const [name, setName] = useState(user.name ?? '');
  const [currency, setCurrency] = useState(user.currency);
  const [msg, setMsg] = useState('');
  const [rules, setRules] = useState<Rule[]>([]);
  const [rule, setRule] = useState<{ keyword: string; categoryId: string | null }>({ keyword: '', categoryId: null });
  const [cat, setCat] = useState({ name: '', type: 'EXPENSE', icon: '🏷️', color: '#6366f1' });
  const [fx, setFx] = useState<{ rates: Record<string, number>; updatedAt: string | null } | null>(null);

  const loadRules = () => api<Rule[]>('/categories/rules').then(setRules);
  useEffect(() => { loadRules(); api('/fx/rates').then(setFx); }, []);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    const r = await api('/me', { method: 'PATCH', body: { name, currency } });
    setUser({ ...user, name: r.name, currency: r.currency });
    setMsg(r.revalued ? `Saved. ${r.revalued} transactions re-valued in ${r.currency}.` : 'Saved.');
  }

  const rateIn = (c: string) => (fx ? fx.rates[c] / fx.rates[user.currency] : 0);

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="space-y-6">
        <form onSubmit={saveProfile} className="card space-y-3 p-5">
          <h2 className="font-semibold">Profile</h2>
          <div><label className="label">Name</label><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div>
            <label className="label">Base currency (all reports use this)</label>
            <select className="input" value={currency} onChange={(e) => setCurrency(e.target.value)}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select>
          </div>
          <button className="btn-primary">Save</button>
          {msg && <p className="text-sm text-emerald-700">{msg}</p>}
        </form>

        <div className="card p-5">
          <h2 className="mb-1 font-semibold">Exchange rates</h2>
          <p className="mb-3 text-xs text-slate-500">1 unit → {user.currency}. Refreshed daily from the ECB feed (static fallback when offline){fx?.updatedAt ? `; last update ${new Date(fx.updatedAt).toLocaleString('en-IN')}` : ''}.</p>
          <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
            {fx && CURRENCIES.filter((c) => c !== user.currency).map((c) => (
              <div key={c} className="rounded-lg bg-slate-50 px-3 py-2"><span className="font-medium">1 {c}</span> = {money(1 / rateIn(c), user.currency, { decimals: true })}</div>
            ))}
          </div>
        </div>
      </div>

      <div className="space-y-6">
        <div className="card p-5">
          <h2 className="mb-3 font-semibold">Categories</h2>
          <div className="mb-4 flex flex-wrap gap-1.5">
            {categories.map((c) => (
              <span key={c.id} className="chip group" style={{ background: `${c.color}22`, color: c.color ?? undefined }}>
                {c.icon} {c.name} <span className="opacity-50">{c._count?.txns}</span>
                <button className="ml-0.5 hidden opacity-60 hover:opacity-100 group-hover:inline" title="Delete" onClick={() => confirm(`Delete "${c.name}"? Its transactions become uncategorised.`) && api(`/categories/${c.id}`, { method: 'DELETE' }).then(reloadCategories)}>✕</button>
              </span>
            ))}
          </div>
          <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); api('/categories', { body: cat }).then(() => { setCat({ ...cat, name: '' }); reloadCategories(); }).catch((err) => setMsg(err.message)); }}>
            <input className="input w-16 text-center" value={cat.icon} onChange={(e) => setCat({ ...cat, icon: e.target.value })} maxLength={4} title="Emoji" />
            <input className="input flex-1" placeholder="New category" required value={cat.name} onChange={(e) => setCat({ ...cat, name: e.target.value })} />
            <select className="input w-32" value={cat.type} onChange={(e) => setCat({ ...cat, type: e.target.value })}><option value="EXPENSE">Expense</option><option value="INCOME">Income</option></select>
            <input type="color" className="h-10 w-12 rounded border border-slate-300" value={cat.color} onChange={(e) => setCat({ ...cat, color: e.target.value })} />
            <button className="btn-primary">Add</button>
          </form>
        </div>

        <div className="card p-5">
          <h2 className="mb-1 font-semibold">Auto-categorisation rules</h2>
          <p className="mb-3 text-xs text-slate-500">"If the description contains… use category…". Rules are also created automatically when you change a transaction's category. They take priority over built-in merchant matching and the ML model.</p>
          <ul className="mb-3 divide-y divide-slate-100 text-sm">
            {rules.map((r) => (
              <li key={r.id} className="flex items-center justify-between py-2">
                <span><code className="rounded bg-slate-100 px-1.5">{r.keyword}</code> → {r.category.icon} {r.category.name}</span>
                <button className="text-xs text-slate-400 hover:text-rose-600" onClick={() => api(`/categories/rules/${r.id}`, { method: 'DELETE' }).then(loadRules)}>✕</button>
              </li>
            ))}
            {!rules.length && <li className="py-2 text-slate-400">No rules yet.</li>}
          </ul>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); api('/categories/rules', { body: rule }).then(() => { setRule({ keyword: '', categoryId: null }); loadRules(); }); }}>
            <input className="input" placeholder="keyword e.g. kirana" required minLength={2} value={rule.keyword} onChange={(e) => setRule({ ...rule, keyword: e.target.value })} />
            <CategorySelect value={rule.categoryId} onChange={(id) => setRule({ ...rule, categoryId: id })} />
            <button className="btn-primary" disabled={!rule.categoryId}>Add</button>
          </form>
        </div>
      </div>
    </div>
  );
}
