import { useCallback, useEffect, useState } from 'react';
import { api, qs, Txn } from '../lib/api';
import { fmtDate, money } from '../lib/format';
import { Amount, CategoryBadge, CategorySelect, Empty, emptyDraft, Modal, TxnDraft, TxnForm } from '../components/ui';
import { useApp } from '../App';

interface Page { items: Txn[]; total: number; page: number; pages: number; totals: { income: number; expense: number } }

export default function Transactions() {
  const { user, categories } = useApp();
  const cur = user.currency;
  const [f, setF] = useState({ q: '', type: '', categoryId: '', source: '', from: '', to: '', sort: '-date' });
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Page | null>(null);
  const [edit, setEdit] = useState<TxnDraft | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [bulkCat, setBulkCat] = useState<string | null>(null);
  const [msg, setMsg] = useState('');

  const query = qs({ ...f, page, size: 25 });
  const load = useCallback(() => api<Page>(`/transactions${query}`).then((d) => { setData(d); setSel(new Set()); }), [query]);
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [load]);
  useEffect(() => setPage(1), [f]);

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  async function bulk(body: object) {
    const r = await api('/transactions/bulk', { body: { ids: [...sel], ...body } });
    setMsg(r.deleted !== undefined ? `Deleted ${r.deleted}` : `Updated ${r.updated}`);
    load();
  }

  const openEdit = (t: Txn) => setEdit({ id: t.id, type: t.type, amount: String(t.amount), currency: t.currency, date: t.date.slice(0, 10), description: t.description ?? '', categoryId: t.categoryId });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="flex-1 text-2xl font-bold">Transactions</h1>
        <a className="btn-outline" href={`/api/transactions/export.csv${query}`}>⬇ Export CSV</a>
        <button className="btn-outline" onClick={async () => { const r = await api('/transactions/auto-categorize', { method: 'POST' }); setMsg(`Auto-categorised ${r.updated} of ${r.scanned} uncategorised`); load(); }}>✨ Auto-categorise</button>
        <button className="btn-primary" onClick={() => setEdit(emptyDraft(cur))}>+ Add</button>
      </div>

      <div className="card grid gap-2 p-3 sm:grid-cols-3 lg:grid-cols-7">
        <input className="input lg:col-span-2" placeholder="Search description or category…" value={f.q} onChange={set('q')} />
        <select className="input" value={f.type} onChange={set('type')}><option value="">All types</option><option value="EXPENSE">Expenses</option><option value="INCOME">Income</option></select>
        <select className="input" value={f.categoryId} onChange={set('categoryId')}>
          <option value="">All categories</option><option value="none">❔ Uncategorised</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
        </select>
        <select className="input" value={f.source} onChange={set('source')}><option value="">Any source</option><option value="manual">Manual</option><option value="csv">CSV import</option><option value="ocr">Receipt</option><option value="recurring">Recurring</option></select>
        <input className="input" type="date" value={f.from} onChange={set('from')} title="From" />
        <input className="input" type="date" value={f.to} onChange={set('to')} title="To" />
      </div>

      {data && (
        <div className="flex flex-wrap items-center gap-4 text-sm text-slate-600">
          <span>{data.total} transactions</span>
          <span className="text-rose-600">Out {money(data.totals.expense, cur)}</span>
          <span className="text-emerald-600">In {money(data.totals.income, cur)}</span>
          <select className="input ml-auto w-44" value={f.sort} onChange={set('sort')}>
            <option value="-date">Newest first</option><option value="date">Oldest first</option><option value="-amount">Largest first</option><option value="amount">Smallest first</option>
          </select>
        </div>
      )}
      {msg && <p className="rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-800">{msg}</p>}

      {sel.size > 0 && (
        <div className="sticky top-14 z-20 flex flex-wrap items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm text-white shadow-lg">
          <span>{sel.size} selected</span>
          <CategorySelect value={bulkCat} onChange={setBulkCat} className="rounded-md bg-white px-2 py-1 text-slate-900" />
          <button className="rounded-md bg-brand-500 px-3 py-1" disabled={!bulkCat} onClick={() => bulk({ categoryId: bulkCat })}>Set category</button>
          <button className="rounded-md bg-rose-500 px-3 py-1" onClick={() => confirm(`Delete ${sel.size} transactions?`) && bulk({ delete: true })}>Delete</button>
          <button className="ml-auto opacity-70 hover:opacity-100" onClick={() => setSel(new Set())}>Clear</button>
        </div>
      )}

      <div className="card overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="w-8 px-3 py-2.5"><input type="checkbox" checked={!!data?.items.length && sel.size === data.items.length} onChange={(e) => setSel(e.target.checked ? new Set(data?.items.map((t) => t.id)) : new Set())} /></th>
              <th className="px-3 py-2.5">Date</th><th className="px-3 py-2.5">Description</th><th className="hidden px-3 py-2.5 md:table-cell">Category</th><th className="hidden px-3 py-2.5 lg:table-cell">Source</th><th className="px-3 py-2.5 text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {data?.items.map((t) => (
              <tr key={t.id} className="cursor-pointer border-t border-slate-100 hover:bg-slate-50" onClick={() => openEdit(t)}>
                <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={sel.has(t.id)} onChange={() => toggle(t.id)} /></td>
                <td className="whitespace-nowrap px-3 py-2.5 text-slate-500">{fmtDate(t.date)}</td>
                <td className="px-3 py-2.5"><div className="font-medium">{t.description ?? '(no description)'}</div><div className="md:hidden"><CategoryBadge c={t.category} auto={t.autoCategory} /></div></td>
                <td className="hidden px-3 py-2.5 md:table-cell"><CategoryBadge c={t.category} auto={t.autoCategory} /></td>
                <td className="hidden px-3 py-2.5 text-xs text-slate-500 lg:table-cell">{{ manual: '✍️ manual', csv: '📄 csv', ocr: '🧾 receipt', recurring: '🔁 recurring' }[t.source]}</td>
                <td className="px-3 py-2.5"><Amount t={t} base={cur} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        {data && !data.items.length && <div className="p-6"><Empty>No transactions match these filters.</Empty></div>}
      </div>

      {data && data.pages > 1 && (
        <div className="flex items-center justify-center gap-2 text-sm">
          <button className="btn-outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>← Prev</button>
          <span>Page {data.page} of {data.pages}</span>
          <button className="btn-outline" disabled={page >= data.pages} onClick={() => setPage(page + 1)}>Next →</button>
        </div>
      )}

      {edit && (
        <Modal title={edit.id ? 'Edit transaction' : 'Add transaction'} onClose={() => setEdit(null)}>
          <TxnForm initial={edit} onSaved={() => { setEdit(null); load(); }} onCancel={() => setEdit(null)} />
          {edit.id && (
            <>
              <p className="mt-3 text-xs text-slate-500">Tip: change the category and SpendWise learns. Similar transactions are categorised that way from now on.</p>
              <button className="btn-danger mt-2" onClick={() => confirm('Delete this transaction?') && api(`/transactions/${edit.id}`, { method: 'DELETE' }).then(() => { setEdit(null); load(); })}>Delete transaction</button>
            </>
          )}
        </Modal>
      )}
    </div>
  );
}
