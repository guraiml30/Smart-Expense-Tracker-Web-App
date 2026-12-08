import { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { api } from '../lib/api';
import { useApp } from '../App';

const NAV = [
  { to: '/', label: 'Dashboard', icon: '🏠' },
  { to: '/transactions', label: 'Transactions', icon: '🧾' },
  { to: '/budgets', label: 'Budgets', icon: '🎯' },
  { to: '/recurring', label: 'Recurring', icon: '🔁' },
  { to: '/import', label: 'Import', icon: '📥' },
  { to: '/reports', label: 'Reports', icon: '📊' },
  { to: '/settings', label: 'Settings', icon: '⚙️' },
];

interface Notification { id: string; kind: string; title: string; body: string; read: boolean; createdAt: string }

function Bell() {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<{ items: Notification[]; unread: number }>({ items: [], unread: 0 });
  const ref = useRef<HTMLDivElement>(null);
  const loc = useLocation();

  const load = () => api('/notifications').then(setData).catch(() => undefined);
  useEffect(() => { load(); }, [loc.pathname]);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, []);

  const icon = (k: string) => ({ budget_exceeded: '🚨', budget_alert: '⚠️', recurring: '🔁', import: '📥' })[k] ?? '🔔';

  return (
    <div className="relative" ref={ref}>
      <button className="btn-ghost relative" onClick={() => setOpen(!open)} aria-label="Notifications">
        🔔{data.unread > 0 && <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">{data.unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-80 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
            <span className="text-sm font-semibold">Notifications</span>
            {data.unread > 0 && <button className="text-xs text-brand-600 hover:underline" onClick={() => api('/notifications/read-all', { method: 'POST' }).then(load)}>Mark all read</button>}
          </div>
          <ul className="max-h-96 overflow-y-auto">
            {data.items.map((n) => (
              <li key={n.id} className={`flex gap-3 border-b border-slate-50 px-4 py-3 text-sm ${n.read ? '' : 'bg-brand-50/60'}`}
                onClick={() => !n.read && api(`/notifications/${n.id}/read`, { method: 'POST' }).then(load)}>
                <span>{icon(n.kind)}</span>
                <div>
                  <div className="font-medium">{n.title}</div>
                  <div className="text-xs text-slate-500">{n.body}</div>
                  <div className="mt-0.5 text-[10px] text-slate-400">{new Date(n.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</div>
                </div>
              </li>
            ))}
            {!data.items.length && <li className="px-4 py-8 text-center text-sm text-slate-400">You're all caught up ✨</li>}
          </ul>
        </div>
      )}
    </div>
  );
}

export default function Layout({ children }: { children: React.ReactNode }) {
  const { user, setUser } = useApp();
  const logout = async () => {
    await api('/auth/logout', { method: 'POST' });
    setUser(null);
  };

  return (
    <div className="min-h-screen md:flex">
      <aside className="hidden w-60 shrink-0 flex-col border-r border-slate-200 bg-white md:flex">
        <div className="flex items-center gap-2 px-5 py-5 text-lg font-bold"><img src="/icon.svg" alt="" className="h-8 w-8" /> SpendWise</div>
        <nav className="flex-1 space-y-0.5 px-3">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/'}
              className={({ isActive }) => `flex items-center gap-3 rounded-lg px-3 py-2 text-sm ${isActive ? 'bg-brand-50 font-semibold text-brand-700' : 'text-slate-600 hover:bg-slate-50'}`}>
              <span>{n.icon}</span>{n.label}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-slate-100 p-4 text-sm">
          <div className="truncate font-medium">{user.name ?? user.email}</div>
          <div className="text-xs text-slate-500">Base currency: {user.currency}</div>
          <button className="mt-2 text-xs text-slate-500 hover:text-rose-600" onClick={logout}>Sign out</button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col pb-16 md:pb-0">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 bg-white/90 px-4 py-2.5 backdrop-blur md:justify-end">
          <div className="flex items-center gap-2 font-bold md:hidden"><img src="/icon.svg" alt="" className="h-7 w-7" /> SpendWise</div>
          <Bell />
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 p-4 md:p-6">{children}</main>
      </div>

      {/* mobile bottom navigation (installable PWA) */}
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-slate-200 bg-white md:hidden">
        {NAV.filter((n) => ['/', '/transactions', '/budgets', '/import', '/reports'].includes(n.to)).map((n) => (
          <NavLink key={n.to} to={n.to} end={n.to === '/'} className={({ isActive }) => `flex flex-col items-center py-2 text-[11px] ${isActive ? 'text-brand-700' : 'text-slate-500'}`}>
            <span className="text-lg">{n.icon}</span>{n.label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
