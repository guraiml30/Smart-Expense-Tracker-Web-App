import { useState } from 'react';
import { api, User } from '../lib/api';
import { CURRENCIES } from '../components/ui';

export default function Login({ onLogin }: { onLogin: (u: User) => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [f, setF] = useState({ name: '', email: '', password: '', currency: 'INR' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e?: React.FormEvent, demo = false) {
    e?.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = demo ? { email: 'demo@spendwise.dev', password: 'demo1234' } : mode === 'login' ? { email: f.email, password: f.password } : f;
      const r = await api<{ user: User }>(`/auth/${demo ? 'login' : mode}`, { body });
      onLogin(r.user);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      <section className="hidden flex-col justify-between bg-gradient-to-br from-brand-600 to-indigo-900 p-12 text-white lg:flex">
        <div className="flex items-center gap-2 text-xl font-bold"><img src="/icon.svg" alt="" className="h-9 w-9" /> SpendWise</div>
        <div>
          <h1 className="text-4xl font-bold leading-tight">Know where every<br />rupee goes.</h1>
          <ul className="mt-6 space-y-2 text-brand-100">
            <li>✨ Auto-categorises your spending, and learns from your edits</li>
            <li>📥 Import bank statements (CSV) or snap a receipt</li>
            <li>🎯 Budgets that warn you at 80%, before it's too late</li>
            <li>🔁 Rent, salary & subscriptions recorded automatically</li>
            <li>🌍 Multi-currency with live exchange rates</li>
          </ul>
        </div>
        <p className="text-sm text-brand-100">Works offline. Add it to your home screen.</p>
      </section>
      <section className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <div className="mb-6 flex items-center gap-2 text-xl font-bold lg:hidden"><img src="/icon.svg" alt="" className="h-8 w-8" /> SpendWise</div>
          <div className="mb-5 grid grid-cols-2 rounded-lg bg-slate-100 p-1 text-sm">
            {(['login', 'register'] as const).map((m) => (
              <button key={m} type="button" onClick={() => setMode(m)} className={`rounded-md py-2 ${mode === m ? 'bg-white font-medium shadow-sm' : 'text-slate-500'}`}>
                {m === 'login' ? 'Sign in' : 'Create account'}
              </button>
            ))}
          </div>
          <form onSubmit={submit} className="space-y-3">
            {mode === 'register' && (
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2"><label className="label">Name</label><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
                <div><label className="label">Currency</label>
                  <select className="input" value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select>
                </div>
              </div>
            )}
            <div><label className="label">Email</label><input className="input" type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></div>
            <div><label className="label">Password</label><input className="input" type="password" required minLength={mode === 'register' ? 8 : 1} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></div>
            {error && <p className="text-sm text-rose-600">{error}</p>}
            <button className="btn-primary w-full" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}</button>
          </form>
          <button className="btn-outline mt-3 w-full" disabled={busy} onClick={() => submit(undefined, true)}>Try the demo account →</button>
          <p className="mt-2 text-center text-xs text-slate-400">demo@spendwise.dev · demo1234</p>
        </div>
      </section>
    </main>
  );
}
