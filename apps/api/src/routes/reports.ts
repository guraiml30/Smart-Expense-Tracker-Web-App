import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma, num } from '../db';
import { h, toDay } from '../lib/http';

const r = Router();

const monthRange = (ym?: string) => {
  const now = new Date();
  const [y, m] = ym?.match(/^\d{4}-\d{2}$/) ? ym.split('-').map(Number) : [now.getUTCFullYear(), now.getUTCMonth() + 1];
  return { start: new Date(Date.UTC(y, m - 1, 1)), end: new Date(Date.UTC(y, m, 1)) };
};

async function totals(userId: string, start: Date, end: Date) {
  const g = await prisma.transaction.groupBy({ by: ['type'], where: { userId, date: { gte: start, lt: end } }, _sum: { amountBase: true }, _count: { _all: true } });
  const get = (t: string) => g.find((x) => x.type === t);
  return { income: num(get('INCOME')?._sum.amountBase), expense: num(get('EXPENSE')?._sum.amountBase), count: g.reduce((s, x) => s + x._count._all, 0) };
}

/** KPIs for a month (default: current), with comparison to the previous month. */
r.get('/summary', h(async (req) => {
  const { month } = z.object({ month: z.string().optional() }).parse(req.query);
  const userId = req.user.id;
  const { start, end } = monthRange(month);
  const prevStart = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() - 1, 1));
  const [cur, prev, user, top] = await Promise.all([
    totals(userId, start, end),
    totals(userId, prevStart, start),
    prisma.user.findUniqueOrThrow({ where: { id: userId } }),
    prisma.transaction.groupBy({
      by: ['categoryId'], where: { userId, type: 'EXPENSE', date: { gte: start, lt: end } },
      _sum: { amountBase: true }, orderBy: { _sum: { amountBase: 'desc' } }, take: 1,
    }),
  ]);
  const topCat = top[0]?.categoryId ? await prisma.category.findUnique({ where: { id: top[0].categoryId } }) : null;
  const now = new Date();
  const daysElapsed = now >= end ? (end.getTime() - start.getTime()) / 86_400_000 : Math.max(1, Math.ceil((now.getTime() - start.getTime()) / 86_400_000));
  return {
    month: start.toISOString().slice(0, 7),
    currency: user.currency,
    monthIncome: cur.income,
    monthSpend: cur.expense,
    net: Math.round((cur.income - cur.expense) * 100) / 100,
    savingsRate: cur.income ? Math.round(((cur.income - cur.expense) / cur.income) * 1000) / 10 : null,
    txnCount: cur.count,
    avgDailySpend: Math.round((cur.expense / daysElapsed) * 100) / 100,
    spendChangePct: prev.expense ? Math.round(((cur.expense - prev.expense) / prev.expense) * 1000) / 10 : null,
    prevMonthSpend: prev.expense,
    topCategory: topCat ? { name: topCat.name, icon: topCat.icon, amount: num(top[0]._sum.amountBase) } : null,
  };
}));

/** Monthly income / expense / net for the last N months (zero-filled). */
r.get('/cashflow', h(async (req) => {
  const { months } = z.object({ months: z.coerce.number().int().min(1).max(36).default(12) }).parse(req.query);
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months + 1, 1));
  const rows = await prisma.$queryRaw<{ month: string; type: string; total: number }[]>`
    SELECT to_char(date_trunc('month', "date"), 'YYYY-MM') AS month, "type"::text AS type, SUM("amountBase")::float AS total
    FROM "Transaction" WHERE "userId" = ${req.user.id} AND "date" >= ${start}
    GROUP BY 1, 2`;
  return Array.from({ length: months }, (_, i) => {
    const d = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + i, 1));
    const key = d.toISOString().slice(0, 7);
    const income = rows.find((x) => x.month === key && x.type === 'INCOME')?.total ?? 0;
    const expense = rows.find((x) => x.month === key && x.type === 'EXPENSE')?.total ?? 0;
    return { month: key, label: d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }), income, expense, net: Math.round((income - expense) * 100) / 100 };
  });
}));

/** Spend (or income) by category for a date range. */
r.get('/categories', h(async (req) => {
  const q = z.object({ from: z.string().optional(), to: z.string().optional(), month: z.string().optional(), type: z.enum(['EXPENSE', 'INCOME']).default('EXPENSE') }).parse(req.query);
  const range = q.from || q.to ? { start: q.from ? toDay(q.from) : new Date(0), end: q.to ? new Date(toDay(q.to).getTime() + 86_400_000) : new Date(8.64e15) } : monthRange(q.month);
  const where: Prisma.TransactionWhereInput = { userId: req.user.id, type: q.type, date: { gte: range.start, lt: range.end } };
  const [groups, cats] = await Promise.all([
    prisma.transaction.groupBy({ by: ['categoryId'], where, _sum: { amountBase: true }, _count: { _all: true } }),
    prisma.category.findMany({ where: { userId: req.user.id } }),
  ]);
  const total = groups.reduce((s, g) => s + num(g._sum.amountBase), 0);
  return groups
    .map((g) => {
      const c = cats.find((x) => x.id === g.categoryId);
      const amount = num(g._sum.amountBase);
      return { categoryId: g.categoryId, name: c?.name ?? 'Uncategorised', icon: c?.icon ?? '❔', color: c?.color ?? '#cbd5e1', total: amount, count: g._count._all, pct: total ? Math.round((amount / total) * 1000) / 10 : 0 };
    })
    .sort((a, b) => b.total - a.total);
}));

/** Daily spend for a month (for the heat-strip / sparkline). */
r.get('/daily', h(async (req) => {
  const { month } = z.object({ month: z.string().optional() }).parse(req.query);
  const { start, end } = monthRange(month);
  const rows = await prisma.$queryRaw<{ day: string; total: number }[]>`
    SELECT to_char("date", 'YYYY-MM-DD') AS day, SUM("amountBase")::float AS total
    FROM "Transaction" WHERE "userId" = ${req.user.id} AND "type" = 'EXPENSE' AND "date" >= ${start} AND "date" < ${end}
    GROUP BY 1`;
  const days = Math.round((end.getTime() - start.getTime()) / 86_400_000);
  return Array.from({ length: days }, (_, i) => {
    const key = new Date(start.getTime() + i * 86_400_000).toISOString().slice(0, 10);
    return { day: key, total: rows.find((x) => x.day === key)?.total ?? 0 };
  });
}));

/** Top merchants by spend (merchant, else the first words of the description). */
r.get('/merchants', h(async (req) => {
  const { months } = z.object({ months: z.coerce.number().int().min(1).max(24).default(3) }).parse(req.query);
  const since = new Date();
  since.setUTCMonth(since.getUTCMonth() - months);
  const rows = await prisma.$queryRaw<{ name: string; total: number; count: number }[]>`
    SELECT INITCAP(LOWER(COALESCE(NULLIF("merchant", ''), SPLIT_PART(REGEXP_REPLACE(COALESCE("description", 'Unknown'), '^(UPI|POS|NEFT|IMPS)[-/ ]+', '', 'i'), ' ', 1)))) AS name,
           SUM("amountBase")::float AS total, COUNT(*)::int AS count
    FROM "Transaction" WHERE "userId" = ${req.user.id} AND "type" = 'EXPENSE' AND "date" >= ${since}
    GROUP BY 1 ORDER BY 2 DESC LIMIT 10`;
  return rows;
}));

export default r;
