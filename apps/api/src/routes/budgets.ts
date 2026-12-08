import { Router } from 'express';
import { z } from 'zod';
import { prisma, num } from '../db';
import { HttpError, h } from '../lib/http';
import { CURRENCIES } from '../lib/fx';
import { budgetsWithStatus, checkBudgets } from '../services';

const r = Router();

const BudgetSchema = z.object({
  categoryId: z.string().nullable().optional(),
  period: z.enum(['monthly', 'weekly']).default('monthly'),
  amount: z.coerce.number().positive(),
  currency: z.enum(CURRENCIES),
  alertPct: z.coerce.number().int().min(10).max(100).default(80),
  startOn: z.string().optional(),
});

r.get('/', h(async (req) => budgetsWithStatus(req.user.id)));

r.post('/', h(async (req) => {
  const body = BudgetSchema.parse(req.body);
  if (body.categoryId && !(await prisma.category.findFirst({ where: { id: body.categoryId, userId: req.user.id, type: 'EXPENSE' } }))) {
    throw new HttpError(400, 'Budgets need an expense category');
  }
  const dup = await prisma.budget.findFirst({ where: { userId: req.user.id, categoryId: body.categoryId ?? null, period: body.period } });
  if (dup) throw new HttpError(409, 'A budget for this category and period already exists. Edit it instead.');
  const b = await prisma.budget.create({
    data: { ...body, categoryId: body.categoryId ?? null, startOn: body.startOn ? new Date(body.startOn) : new Date(), userId: req.user.id },
  });
  checkBudgets(req.user.id).catch(() => undefined);
  return b;
}));

r.patch('/:id', h(async (req) => {
  const body = BudgetSchema.partial().omit({ categoryId: true }).parse(req.body);
  const { count } = await prisma.budget.updateMany({ where: { id: req.params.id, userId: req.user.id }, data: { ...body, startOn: body.startOn ? new Date(body.startOn) : undefined } });
  if (!count) throw new HttpError(404, 'Budget not found');
  return prisma.budget.findUnique({ where: { id: req.params.id } });
}));

r.delete('/:id', h(async (req) => {
  const { count } = await prisma.budget.deleteMany({ where: { id: req.params.id, userId: req.user.id } });
  if (!count) throw new HttpError(404, 'Budget not found');
  return { ok: true };
}));

/** Daily cumulative spend vs the ideal straight-line burn for the current period. */
r.get('/:id/burn', h(async (req) => {
  const b = (await budgetsWithStatus(req.user.id)).find((x) => x.id === req.params.id);
  if (!b) throw new HttpError(404, 'Budget not found');
  const txns = await prisma.transaction.findMany({
    where: { userId: req.user.id, type: 'EXPENSE', date: { gte: b.window.start, lt: b.window.end }, ...(b.categoryId ? { categoryId: b.categoryId } : {}) },
    select: { date: true, amountBase: true },
  });
  const days = Math.round((b.window.end.getTime() - b.window.start.getTime()) / 86_400_000);
  const today = Math.floor((Date.now() - b.window.start.getTime()) / 86_400_000);
  const perDay = new Array(days).fill(0);
  txns.forEach((t) => { perDay[Math.floor((t.date.getTime() - b.window.start.getTime()) / 86_400_000)] += num(t.amountBase); });
  let cum = 0;
  return perDay.map((v, i) => {
    cum += v;
    return {
      day: new Date(b.window.start.getTime() + i * 86_400_000).toISOString().slice(0, 10),
      actual: i <= today ? Math.round(cum * 100) / 100 : null,
      ideal: Math.round((b.status.limit / days) * (i + 1) * 100) / 100,
    };
  });
}));

export default r;
