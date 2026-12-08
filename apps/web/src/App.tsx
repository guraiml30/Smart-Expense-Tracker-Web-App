import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { api, Category, User } from './lib/api';
import Layout from './components/Layout';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Transactions from './pages/Transactions';
import Budgets from './pages/Budgets';
import Recurring from './pages/Recurring';
import ImportPage from './pages/Import';
import Reports from './pages/Reports';
import Settings from './pages/Settings';

interface Ctx {
  user: User;
  categories: Category[];
  reloadCategories: () => Promise<void>;
  setUser: (u: User | null) => void;
}
const AppCtx = createContext<Ctx>(null as unknown as Ctx);
export const useApp = () => useContext(AppCtx);

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [checked, setChecked] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);

  const reloadCategories = useCallback(async () => setCategories(await api<Category[]>('/categories')), []);

  useEffect(() => {
    api<User>('/auth/me').then(setUser).catch(() => setUser(null)).finally(() => setChecked(true));
    const onLogout = () => setUser(null);
    window.addEventListener('spendwise:logout', onLogout);
    return () => window.removeEventListener('spendwise:logout', onLogout);
  }, []);

  useEffect(() => { if (user) reloadCategories().catch(() => undefined); }, [user, reloadCategories]);

  if (!checked) return <div className="p-10 text-center text-sm text-slate-500">Loading…</div>;
  if (!user) return <Login onLogin={setUser} />;

  return (
    <AppCtx.Provider value={{ user, categories, reloadCategories, setUser }}>
      <Layout>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/transactions" element={<Transactions />} />
          <Route path="/budgets" element={<Budgets />} />
          <Route path="/recurring" element={<Recurring />} />
          <Route path="/import" element={<ImportPage />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Layout>
    </AppCtx.Provider>
  );
}
