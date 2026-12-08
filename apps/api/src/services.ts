/** Database-backed services shared by routes, the worker and the seed. */
import { Prisma, TxnType } from '@prisma/client';
import { prisma, num } from './db';
import { FALLBACK_RATES, convert } from './lib/fx';
import { NaiveBayes, suggestCategory, Suggestion } from './lib/categorize';
import { budgetStatus, periodWindow } from './lib/periods';
import { dueOccurrences, nextOccurrence } from './lib/recurring';

// ── FX ─────────────────────────────────────────────────────────────────────
let rateCache: { at: number; rates: Record<string, number> } | null = null;

export async function getRates(): Promise<Record<string, number>> {
  if (rateCache && Date.now() - rateCache.at < 10 * 60_000) return rateCache.rates;
  const rows = await prisma.fxRate.findMany();
  const rates = { ...FALLBACK_RATES, ...Object.fromEntries(rows.map((r) => [r.quote, num(r.rate)])) };
  rateCache = { at: Date.now(), rates };
  return rates;
}

/** Pull fresh rates from a free ECB-based feed; keeps fallbacks for anything it doesn't cover. */
export async function refreshRates() {
  const url = process.env.FX_URL ?? 'https://api.frankfurter.dev/v1/latest?base=USD';
  const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`FX feed ${r.status}`);
  const body = (await r.json()) as { rates: Record<string, number> };
  const rates = { USD: 1, ...body.rates };
  const known = Object.keys(FALLBACK_RATES).filter((c) => rates[c]);
  await prisma.$transaction(
    known.map((quote) => prisma.fxRate.upsert({ where: { quote }, update: { rate: rates[quote] }, create: { quote, rate: rates[quote] } })),
  );
  rateCache = null;
  return { updated: known.length };
}

export async function toBase(amount: number, currency: string, base: string) {
  return convert(amount, currency, base, await getRates());
}

// ── categories ─────────────────────────────────────────────────────────────
export const DEFAULT_CATEGORIES: { name: string; type: TxnType; icon: string; color: string }[] = [
  { name: 'Food', type: 'EXPENSE', icon: '🍔', color: '#f97316' },
  { name: 'Groceries', type: 'EXPENSE', icon: '🛒', color: '#84cc16' },
  { name: 'Transport', type: 'EXPENSE', icon: '🚕', color: '#0ea5e9' },
  { name: 'Shopping', type: 'EXPENSE', icon: '🛍️', color: '#ec4899' },
  { name: 'Housing', type: 'EXPENSE', icon: '🏠', color: '#8b5cf6' },
  { name: 'Bills & Utilities', type: 'EXPENSE', icon: '💡', color: '#eab308' },
  { name: 'Subscriptions', type: 'EXPENSE', icon: '📺', color: '#6366f1' },
  { name: 'Entertainment', type: 'EXPENSE', icon: '🎬', color: '#f43f5e' },
  { name: 'Health', type: 'EXPENSE', icon: '💊', color: '#10b981' },
  { name: 'Education', type: 'EXPENSE', icon: '📚', color: '#14b8a6' },
  { name: 'Travel', type: 'EXPENSE', icon: '✈️', color: '#06b6d4' },
  { name: 'Software & Cloud', type: 'EXPENSE', icon: '☁️', color: '#64748b' },
  { name: 'Other', type: 'EXPENSE', icon: '📦', color: '#94a3b8' },
  { name: 'Salary', type: 'INCOME', icon: '💼', color: '#16a34a' },
  { name: 'Freelance', type: 'INCOME', icon: '🧑‍💻', color: '#22c55e' },
  { name: 'Interest', type: 'INCOME', icon: '🏦', color: '#4ade80' },
  { name: 'Refunds', type: 'INCOME', icon: '↩️', color: '#86efac' },
  { name: 'Other Income', type: 'INCOME', icon: '💰', color: '#bbf7d0' },
];

export async function createDefaultCategories(userId: string) {
  await prisma.category.createMany({ data: DEFAULT_CATEGORIES.map((c) => ({ ...c, userId })), skipDuplicates: true });
}

// per-user categoriser (rules + Naive Bayes trained on manually-confirmed history), cached briefly
const catCache = new Map<string, { at: number; model: NaiveBayes; rules: { keyword: string; category: string }[]; byName: Map<string, string> }>();

export function invalidateCategorizer(userId: string) {
  catCache.delete(userId);
}

async function categorizer(userId: string) {
  const hit = catCache.get(userId);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit;
  const [cats, rules, history] = await Promise.all([
    prisma.category.findMany({ where: { userId } }),
    prisma.categoryRule.findMany({ where: { userId }, include: { category: true } }),
    prisma.transaction.findMany({
      where: { userId, categoryId: { not: null }, autoCategory: false, description: { not: null } },
      select: { description: true, category: { select: { name: true } } },
      orderBy: { date: 'desc' },
      take: 2000,
    }),
  ]);
  const model = new NaiveBayes().train(history.map((h) => ({ text: h.description!, label: h.category!.name })));
  const entry = {
    at: Date.now(),
    model,
    rules: rules.map((r) => ({ keyword: r.keyword, category: r.category.name })),
    byName: new Map(cats.map((c) => [`${c.type}:${c.name.toLowerCase()}`, c.id])),
  };
  catCache.set(userId, entry);
  return entry;
}

export async function categorize(userId: string, description: string | null | undefined, type: TxnType): Promise<(Suggestion & { categoryId: string }) | null> {
  if (!description) return null;
  const c = await categorizer(userId);
  const s = suggestCategory(description, type, c.rules, c.model);
  const id = s && c.byName.get(`${type}:${s.category.toLowerCase()}`);
  return s && id ? { ...s, categoryId: id } : null;
}

export async function categoryIdByName(userId: string, name: string, type: TxnType) {
  return (await categorizer(userId)).byName.get(`${type}:${name.toLowerCase()}`) ?? null;
}

// ── notifications ──────────────────────────────────────────────────────────
export async function notify(userId: string, n: { kind: string; title: string; body: string; dedupeKey?: string }) {
  try {
    await prisma.notification.create({ data: { userId, ...n } });
  } catch (e) {
    if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e; // already notified
  }
}

// ── budgets ────────────────────────────────────────────────────────────────
export async function budgetsWithStatus(userId: string, now = new Date()) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const budgets = await prisma.budget.findMany({ where: { userId }, include: { category: true }, orderBy: { createdAt: 'asc' } });
  const rates = await getRates();
  return Promise.all(
    budgets.map(async (b) => {
      const window = periodWindow(b.period, now);
      const agg = await prisma.transaction.aggregate({
        where: { userId, type: 'EXPENSE', date: { gte: window.start, lt: window.end }, ...(b.categoryId ? { categoryId: b.categoryId } : {}) },
        _sum: { amountBase: true },
      });
      const limit = convert(num(b.amount), b.currency, user.currency, rates).amount;
      return { ...b, window, baseCurrency: user.currency, status: budgetStatus(num(agg._sum.amountBase), limit, window, now, b.alertPct) };
    }),
  );
}

/** Creates "80% used" / "exceeded" notifications once per budget per period. */
export async function checkBudgets(userId: string) {
  for (const b of await budgetsWithStatus(userId)) {
    if (b.status.state === 'ok') continue;
    const label = b.category ? `${b.category.icon ?? ''} ${b.category.name}`.trim() : 'Overall';
    const periodKey = b.window.start.toISOString().slice(0, 10);
    const fmt = (n: number) => `${b.baseCurrency} ${n.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
    if (b.status.state === 'exceeded') {
      await notify(userId, {
        kind: 'budget_exceeded',
        title: `${label} budget exceeded`,
        body: `You've spent ${fmt(b.status.spent)} of ${fmt(b.status.limit)} (${b.status.pct}%) this ${b.period === 'monthly' ? 'month' : 'week'}.`,
        dedupeKey: `exceeded:${b.id}:${periodKey}`,
      });
    } else {
      await notify(userId, {
        kind: 'budget_alert',
        title: `${label} budget at ${Math.floor(b.status.pct)}%`,
        body: `${fmt(b.status.remaining)} left. At your current pace you'll spend ${fmt(b.status.projected)} by period end. Daily allowance: ${fmt(b.status.dailyAllowance)}.`,
        dedupeKey: `alert:${b.id}:${periodKey}`,
      });
    }
  }
}

// ── transactions ───────────────────────────────────────────────────────────
export async function createTxn(
  userId: string,
  data: {
    type: TxnType;
    amount: number;
    currency: string;
    date: Date;
    description?: string | null;
    merchant?: string | null;
    categoryId?: string | null;
    source?: 'manual' | 'csv' | 'ocr' | 'recurring';
    recurringId?: string;
    importHash?: string;
  },
) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { currency: true } });
  const { rate, amount: amountBase } = await toBase(data.amount, data.currency, user.currency);
  let categoryId = data.categoryId ?? null;
  let autoCategory = false;
  if (categoryId) {
    const ok = await prisma.category.findFirst({ where: { id: categoryId, userId } });
    if (!ok) categoryId = null;
  } else {
    const s = await categorize(userId, data.description ?? data.merchant, data.type);
    if (s) {
      categoryId = s.categoryId;
      autoCategory = true;
    }
  }
  return prisma.transaction.create({
    data: { ...data, userId, categoryId, autoCategory, fxRate: rate, amountBase, source: data.source ?? 'manual' },
    include: { category: true },
  });
}

// ── recurring ──────────────────────────────────────────────────────────────
/** Realise every due occurrence (catching up missed days), then advance nextRun. */
export async function processRecurring(userId?: string, now = new Date()) {
  const rules = await prisma.recurringRule.findMany({ where: { active: true, nextRun: { lte: now }, ...(userId ? { userId } : {}) } });
  let created = 0;
  for (const r of rules) {
    const dates = dueOccurrences(r.pattern, r.nextRun, now);
    for (const d of dates) {
      await createTxn(r.userId, {
        type: r.type,
        amount: num(r.amount),
        currency: r.currency,
        date: d,
        description: r.description ?? 'Recurring',
        categoryId: r.categoryId,
        source: 'recurring',
        recurringId: r.id,
        importHash: `rec:${r.id}:${d.toISOString().slice(0, 10)}`, // idempotent if the job runs twice
      }).catch((e) => {
        if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
      });
      created++;
    }
    const last = dates[dates.length - 1] ?? r.nextRun;
    await prisma.recurringRule.update({ where: { id: r.id }, data: { lastRun: last, nextRun: nextOccurrence(r.pattern, last) } });
    if (dates.length) {
      await notify(r.userId, {
        kind: 'recurring',
        title: `Recurring: ${r.description ?? 'transaction'} added`,
        body: `${dates.length} occurrence${dates.length > 1 ? 's' : ''} of ${r.currency} ${num(r.amount)} recorded automatically.`,
        dedupeKey: `rec:${r.id}:${last.toISOString().slice(0, 10)}`,
      });
    }
  }
  return { rules: rules.length, created };
}
