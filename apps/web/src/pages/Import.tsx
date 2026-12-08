import { useState } from 'react';
import { api, Txn } from '../lib/api';
import { money } from '../lib/format';
import { CURRENCIES, emptyDraft, TxnDraft, TxnForm } from '../components/ui';
import { useApp } from '../App';

interface Mapping { date: string; description: string; amount?: string; debit?: string; credit?: string; type?: string; currency?: string; category?: string; dayFirst?: boolean }
interface Preview {
  headers: string[]; mapping: Mapping; totalRows: number;
  preview: { row: number; date: string; description: string; type: 'EXPENSE' | 'INCOME'; amount: number }[];
  previewErrors: { row: number; error: string }[];
}
interface Receipt { engine: string; lines: string[]; draft: { merchant: string | null; date: string | null; total: number | null; currency: string | null }; suggestion: { categoryId: string; category: string } | null }

const SAMPLE = `Date,Narration,Withdrawal Amt.,Deposit Amt.
01/11/2026,UPI-SWIGGY-Order,428.00,
02/11/2026,UPI-UBER INDIA,236.50,
04/11/2026,NEFT CR-UPWORK Freelance,,14250.00
06/11/2026,UPI-SHARMA KIRANA STORE,340.00,
07/11/2026,UPI-AMAZON PAY,2199.00,
`;

function CsvImport() {
  const { user } = useApp();
  const [file, setFile] = useState<File | null>(null);
  const [p, setP] = useState<Preview | null>(null);
  const [m, setM] = useState<Mapping | null>(null);
  const [currency, setCurrency] = useState(user.currency);
  const [result, setResult] = useState<{ imported: number; duplicates: number; failed: number; autoCategorised: number; errors: { row: number; error: string }[] } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function choose(f: File | null) {
    setFile(f); setP(null); setResult(null); setError('');
    if (!f) return;
    const form = new FormData();
    form.append('file', f);
    try {
      const r = await api<Preview>('/import/csv/preview', { form });
      setP(r); setM(r.mapping);
    } catch (e) { setError((e as Error).message); }
  }

  async function commit() {
    setBusy(true); setError('');
    const form = new FormData();
    form.append('file', file!);
    form.append('mapping', JSON.stringify(m));
    form.append('currency', currency);
    try { setResult(await api('/import/csv', { form })); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  const col = (k: keyof Mapping, label: string, optional = true) => (
    <div>
      <label className="label">{label}</label>
      <select className="input" value={(m?.[k] as string) ?? ''} onChange={(e) => setM({ ...m!, [k]: e.target.value || undefined })}>
        {optional && <option value="">(none)</option>}
        {p!.headers.map((h) => <option key={h}>{h}</option>)}
      </select>
    </div>
  );

  const downloadSample = () => {
    const url = URL.createObjectURL(new Blob([SAMPLE], { type: 'text/csv' }));
    Object.assign(document.createElement('a'), { href: url, download: 'sample-statement.csv' }).click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="card space-y-4 p-5">
      <div>
        <h2 className="font-semibold">📄 Bank / card statement (CSV)</h2>
        <p className="text-sm text-slate-500">Works with most Indian bank exports (separate Withdrawal/Deposit columns) and single signed-amount files. Re-importing the same file skips duplicates.</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <input type="file" accept=".csv,text/csv" onChange={(e) => choose(e.target.files?.[0] ?? null)} className="text-sm" />
        <button className="btn-ghost text-xs" onClick={downloadSample}>⬇ Sample CSV</button>
      </div>
      {error && <p className="text-sm text-rose-600">{error}</p>}

      {p && m && !result && (
        <>
          <div>
            <h3 className="mb-2 text-sm font-semibold">1. Check the column mapping <span className="font-normal text-slate-500">({p.totalRows} rows found; we guessed these)</span></h3>
            <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
              {col('date', 'Date', false)}{col('description', 'Description', false)}
              {m.debit !== undefined || m.credit !== undefined ? <>{col('debit', 'Debit / withdrawal')}{col('credit', 'Credit / deposit')}</> : col('amount', 'Amount (signed)')}
              {col('type', 'Dr/Cr column')}{col('currency', 'Currency column')}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-4 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" checked={m.dayFirst !== false} onChange={(e) => setM({ ...m, dayFirst: e.target.checked })} /> Dates are day-first (DD/MM/YYYY)</label>
              <label className="flex items-center gap-2">Default currency <select className="input w-24 py-1" value={currency} onChange={(e) => setCurrency(e.target.value)}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select></label>
              <button className="btn-ghost text-xs" onClick={() => setM(m.debit !== undefined || m.credit !== undefined ? { ...m, debit: undefined, credit: undefined, amount: p.headers[2] } : { ...m, amount: undefined, debit: p.headers[2], credit: p.headers[3] })}>
                Switch to {m.debit !== undefined || m.credit !== undefined ? 'single amount column' : 'debit + credit columns'}
              </button>
            </div>
          </div>
          <div>
            <h3 className="mb-2 text-sm font-semibold">2. Preview (using the guessed mapping)</h3>
            <table className="w-full text-sm">
              <tbody>
                {p.preview.map((r) => (
                  <tr key={r.row} className="border-t border-slate-100">
                    <td className="py-1.5 text-slate-500">{r.date}</td><td className="py-1.5">{r.description}</td>
                    <td className={`py-1.5 text-right tabular ${r.type === 'INCOME' ? 'text-emerald-600' : ''}`}>{r.type === 'INCOME' ? '+' : '−'}{money(r.amount, currency, { decimals: true })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {p.previewErrors.length > 0 && <p className="mt-1 text-xs text-amber-700">{p.previewErrors.length} preview row(s) unreadable, e.g. row {p.previewErrors[0].row}: {p.previewErrors[0].error}</p>}
          </div>
          <button className="btn-primary" disabled={busy} onClick={commit}>{busy ? 'Importing…' : `3. Import ${p.totalRows} rows`}</button>
        </>
      )}

      {result && (
        <div className="rounded-xl bg-emerald-50 p-4 text-sm text-emerald-900">
          <div className="text-base font-semibold">✅ Imported {result.imported} transactions</div>
          <div>{result.autoCategorised} auto-categorised · {result.duplicates} duplicates skipped · {result.failed} rows unreadable</div>
          {result.errors.length > 0 && <ul className="mt-2 list-disc pl-5 text-rose-700">{result.errors.slice(0, 5).map((e) => <li key={e.row}>Row {e.row}: {e.error}</li>)}</ul>}
          <button className="btn-outline mt-3" onClick={() => choose(null)}>Import another file</button>
        </div>
      )}
    </div>
  );
}

function ReceiptImport() {
  const { user } = useApp();
  const [r, setR] = useState<Receipt | null>(null);
  const [draft, setDraft] = useState<TxnDraft | null>(null);
  const [saved, setSaved] = useState<Txn | null>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState('');

  const use = (res: Receipt) => {
    setR(res);
    setSaved(null);
    setDraft({
      ...emptyDraft(res.draft.currency ?? user.currency),
      amount: res.draft.total ? String(res.draft.total) : '',
      date: res.draft.date ?? emptyDraft(user.currency).date,
      description: res.draft.merchant ?? '',
      categoryId: res.suggestion?.categoryId ?? null,
      source: 'ocr',
    });
  };

  async function upload(f: File | null) {
    if (!f) return;
    setError('');
    const form = new FormData();
    form.append('image', f);
    try { use(await api<Receipt>('/import/receipt', { form })); } catch (e) { setError((e as Error).message); }
  }

  return (
    <div className="card space-y-4 p-5">
      <div>
        <h2 className="font-semibold">🧾 Receipt scan <span className="chip ml-1 bg-amber-100 text-amber-800">OCR stub</span></h2>
        <p className="text-sm text-slate-500">Upload a photo: the stub OCR returns sample lines and our parser extracts merchant, date and total. You can also paste text from any real OCR app.</p>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 p-6 text-sm text-slate-500 hover:border-brand-400">
          <span className="text-3xl">📷</span>Tap to upload / take a photo
          <input type="file" accept="image/*,application/pdf" capture="environment" className="hidden" onChange={(e) => upload(e.target.files?.[0] ?? null)} />
        </label>
        <div>
          <textarea className="input h-24 font-mono text-xs" placeholder={'…or paste receipt text\nSTARBUCKS\n12/11/2026\nTOTAL 385.00'} value={text} onChange={(e) => setText(e.target.value)} />
          <button className="btn-outline mt-1" disabled={text.length < 3} onClick={() => api<Receipt>('/import/receipt/text', { body: { text } }).then(use).catch((e) => setError(e.message))}>Parse text</button>
        </div>
      </div>
      {error && <p className="text-sm text-rose-600">{error}</p>}
      {r && draft && (
        <div className="grid gap-4 md:grid-cols-2">
          <pre className="max-h-64 overflow-auto rounded-xl bg-slate-900 p-4 text-xs text-slate-100">{r.lines.join('\n')}</pre>
          <div>
            <h3 className="mb-2 text-sm font-semibold">Confirm the transaction</h3>
            {saved ? (
              <div className="rounded-xl bg-emerald-50 p-4 text-sm text-emerald-900">✅ Saved {money(saved.amount, saved.currency, { decimals: true })} · {saved.category?.name ?? 'Uncategorised'}</div>
            ) : (
              <TxnForm key={r.lines.join()} initial={draft} onSaved={setSaved} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function ImportPage() {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Import</h1>
      <CsvImport />
      <ReceiptImport />
    </div>
  );
}
