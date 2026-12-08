import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma, num } from '../db';
import { HttpError, h, toDay } from '../lib/http';
import { CURRENCIES } from '../lib/fx';
import { learnKeyword } from '../lib/categorize';
import { categorize, checkBudgets, createTxn, invalidateCategorizer, toBase } from '../services';

const r = Router();

const TxnSchema = z.object({
  type: z.enum(['EXPENSE', 'INCOME']).default('EXPENSE'),
  amount: z.coerce.number().positive().max(1e11),
  currency: z.enum(CURRENCIES),
  date: z.string(),
  description: z.string().trim().max(300).optional(),
  merchant: z.string().trim().max(120).optional(),
  categoryId: z.string().nullable().optional(),
  source: z.enum(['manual', 'csv', 'ocr']).default('manual'),
});

const ListQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  size: z.coerce.number().int().min(1).max(200).default(25),
  q: z.string().trim().max(100).optional(),
  type: z.enum(['EXPENSE', 'INCOME']).optional(),
  categoryId: z.string().optional(), // "none" = uncategorised
  source: z.enum(['manual', 'csv', 'ocr', 'recurring']).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  min: z.coerce.number().optional(),
  max: z.coerce.number().optional(),
  sort: z.enum(['date', '-date', 'amount', '-amount']).default('-date'),
});

function whereFrom(userId: string, q: z.infer<typeof ListQuery>): Prisma.TransactionWhereInput {
  return {
    userId,
    ...(q.type ? { type: q.type } : {}),
    ...(q.source ? { source: q.source } : {}),
    ...(q.categoryId ? { categoryId: q.categoryId === 'none' ? null : q.categoryId } : {}),
    ...(q.from || q.to ? { date: { ...(q.from ? { gte: toDay(q.from) } : {}), ...(q.to ? { lte: toDay(q.to) } : {}) } } : {}),
    ...(q.min !== undefined || q.max !== undefined ? { amountBase: { ...(q.min !== undefined ? { gte: q.min } : {}), ...(q.max !== undefined ? { lte: q.max } : {}) } } : {}),
    ...(q.q
      ? { OR: [{ description: { contains: q.q, mode: 'insensitive' } }, { merchant: { contains: q.q, mode: 'insensitive' } }, { category: { name: { contains: q.q, mode: 'insensitive' } } }] }
      : {}),
  };
}

r.get('/', h(async (req) => {
  const q = ListQuery.parse(req.query);
  const where = whereFrom(req.user.id, q);
  const orderBy: Prisma.TransactionOrderByWithRelationInput[] =
    q.sort.endsWith('amount') ? [{ amountBase: q.sort.startsWith('-') ? 'desc' : 'asc' }] : [{ date: q.sort.startsWith('-') ? 'desc' : 'asc' }, { createdAt: 'desc' }];
  const [items, total, sums] = await Promise.all([
    prisma.transaction.findMany({ where, orderBy, skip: (q.page - 1) * q.size, take: q.size, include: { category: true } }),
    prisma.transaction.count({ where }),
    prisma.transaction.groupBy({ by: ['type'], where, _sum: { amountBase: true } }),
  ]);
  const sum = (t: string) => num(sums.find((s) => s.type === t)?._sum.amountBase);
  return { items, total, page: q.page, size: q.size, pages: Math.ceil(total / q.size), totals: { income: sum('INCOME'), expense: sum('EXPENSE') } };
}));

r.get('/export.csv', h(async (req, res) => {
  const q = ListQuery.parse({ ...req.query, page: 1, size: 200 });
  const rows = await prisma.transaction.findMany({ where: whereFrom(req.user.id, q), orderBy: { date: 'desc' }, include: { category: true }, take: 50_000 });
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = rows.map((t) =>
    [t.date.toISOString().slice(0, 10), t.type, t.description, t.category?.name, num(t.amount), t.currency, num(t.amountBase), t.source].map(esc).join(','),
  );
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="spendwise-transactions.csv"');
  res.send(['date,type,description,category,amount,currency,amount_base,source', ...lines].join('\n'));
}));

/** What would the categoriser pick for this description? (live hint in the add form) */
r.get('/suggest', h(async (req) => {
  const q = z.object({ description: z.string().max(300), type: z.enum(['EXPENSE', 'INCOME']).default('EXPENSE') }).parse(req.query);
  return (await categorize(req.user.id, q.description, q.type)) ?? null;
}));

r.post('/', h(async (req) => {
  const body = TxnSchema.parse(req.body);
  const txn = await createTxn(req.user.id, { ...body, date: toDay(body.date) });
  if (txn.type === 'EXPENSE') checkBudgets(req.user.id).catch(() => undefined); // nudge immediately, not just nightly
  return txn;
}));

r.patch('/:id', h(async (req) => {
  const body = TxnSchema.partial().parse(req.body);
  const userId = req.user.id;
  const cur = await prisma.transaction.findFirst({ where: { id: req.params.id, userId } });
  if (!cur) throw new HttpError(404, 'Transaction not found');

  const data: Prisma.TransactionUncheckedUpdateInput = {
    ...(body.type ? { type: body.type } : {}),
    ...(body.description !== undefined ? { description: body.description } : {}),
    ...(body.merchant !== undefined ? { merchant: body.merchant } : {}),
    ...(body.date ? { date: toDay(body.date) } : {}),
  };
  if (body.amount !== undefined || body.currency) {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const amount = body.amount ?? num(cur.amount);
    const currency = body.currency ?? cur.currency;
    const fx = await toBase(amount, currency, user.currency);
    Object.assign(data, { amount, currency, fxRate: fx.rate, amountBase: fx.amount });
  }
  if (body.categoryId !== undefined && body.categoryId !== cur.categoryId) {
    if (body.categoryId && !(await prisma.category.findFirst({ where: { id: body.categoryId, userId } }))) throw new HttpError(400, 'Unknown category');
    data.categoryId = body.categoryId;
    data.autoCategory = false;
    // learn from the correction so similar transactions get it right next time
    const kw = body.categoryId && learnKeyword(cur.description ?? '');
    if (kw && body.categoryId) {
      await prisma.categoryRule.upsert({
        where: { userId_keyword: { userId, keyword: kw } },
        update: { categoryId: body.categoryId },
        create: { userId, keyword: kw, categoryId: body.categoryId },
      });
    }
    invalidateCategorizer(userId);
  }
  return prisma.transaction.update({ where: { id: cur.id }, data, include: { category: true } });
}));

r.delete('/:id', h(async (req) => {
  const { count } = await prisma.transaction.deleteMany({ where: { id: req.params.id, userId: req.user.id } });
  if (!count) throw new HttpError(404, 'Transaction not found');
  return { ok: true };
}));

/** Bulk: { ids, categoryId } to recategorise or { ids, delete: true } */
r.post('/bulk', h(async (req) => {
  const body = z.object({ ids: z.array(z.string()).min(1).max(500), categoryId: z.string().nullable().optional(), delete: z.boolean().optional() }).parse(req.body);
  const where = { id: { in: body.ids }, userId: req.user.id };
  if (body.delete) return { deleted: (await prisma.transaction.deleteMany({ where })).count };
  if (body.categoryId === undefined) throw new HttpError(400, 'Nothing to do');
  if (body.categoryId && !(await prisma.category.findFirst({ where: { id: body.categoryId, userId: req.user.id } }))) throw new HttpError(400, 'Unknown category');
  const { count } = await prisma.transaction.updateMany({ where, data: { categoryId: body.categoryId, autoCategory: false } });
  invalidateCategorizer(req.user.id);
  return { updated: count };
}));

/** Run the categoriser over every uncategorised transaction. */
r.post('/auto-categorize', h(async (req) => {
  const userId = req.user.id;
  const rows = await prisma.transaction.findMany({ where: { userId, categoryId: null }, select: { id: true, description: true, merchant: true, type: true } });
  let updated = 0;
  for (const t of rows) {
    const s = await categorize(userId, t.description ?? t.merchant, t.type);
    if (s) {
      await prisma.transaction.update({ where: { id: t.id }, data: { categoryId: s.categoryId, autoCategory: true } });
      updated++;
    }
  }
  return { scanned: rows.length, updated };
}));

export default r;
