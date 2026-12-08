import { Router } from 'express';
import { z } from 'zod';
import { prisma, num } from '../db';
import { HttpError, h, toDay } from '../lib/http';
import { CURRENCIES } from '../lib/fx';
import { describePattern, isValidPattern, nextOccurrence } from '../lib/recurring';
import { createTxn, processRecurring } from '../services';

const r = Router();

const RuleSchema = z.object({
  type: z.enum(['EXPENSE', 'INCOME']).default('EXPENSE'),
  pattern: z.string().refine(isValidPattern, 'Use daily, weekly:MON, monthly:1 (or monthly:last), yearly:03-15'),
  amount: z.coerce.number().positive(),
  currency: z.enum(CURRENCIES),
  categoryId: z.string().nullable().optional(),
  description: z.string().trim().max(200).optional(),
  startOn: z.string().optional(), // first possible date (inclusive); defaults to today
  active: z.boolean().optional(),
});

const withMeta = <T extends { pattern: string }>(rule: T) => ({ ...rule, schedule: describePattern(rule.pattern) });

r.get('/', h(async (req) => {
  const rules = await prisma.recurringRule.findMany({
    where: { userId: req.user.id },
    include: { category: true, _count: { select: { txns: true } } },
    orderBy: [{ active: 'desc' }, { nextRun: 'asc' }],
  });
  return rules.map(withMeta);
}));

r.post('/', h(async (req) => {
  const body = RuleSchema.parse(req.body);
  const start = body.startOn ? toDay(body.startOn) : new Date();
  const { startOn: _s, ...data } = body;
  const rule = await prisma.recurringRule.create({ data: { ...data, userId: req.user.id, nextRun: nextOccurrence(body.pattern, start, true) } });
  await processRecurring(req.user.id); // if it's due today, book it now
  return withMeta(rule);
}));

r.patch('/:id', h(async (req) => {
  const body = RuleSchema.partial().parse(req.body);
  const cur = await prisma.recurringRule.findFirst({ where: { id: req.params.id, userId: req.user.id } });
  if (!cur) throw new HttpError(404, 'Rule not found');
  const { startOn, ...data } = body;
  const pattern = body.pattern ?? cur.pattern;
  const reschedule = body.pattern || startOn || (body.active && !cur.active);
  const rule = await prisma.recurringRule.update({
    where: { id: cur.id },
    data: { ...data, ...(reschedule ? { nextRun: nextOccurrence(pattern, startOn ? toDay(startOn) : new Date(), true) } : {}) },
  });
  return withMeta(rule);
}));

r.delete('/:id', h(async (req) => {
  const { count } = await prisma.recurringRule.deleteMany({ where: { id: req.params.id, userId: req.user.id } });
  if (!count) throw new HttpError(404, 'Rule not found');
  return { ok: true };
}));

/** Book one occurrence today without changing the schedule (e.g. paid early). */
r.post('/:id/run', h(async (req) => {
  const rule = await prisma.recurringRule.findFirst({ where: { id: req.params.id, userId: req.user.id } });
  if (!rule) throw new HttpError(404, 'Rule not found');
  const today = new Date();
  return createTxn(req.user.id, {
    type: rule.type,
    amount: num(rule.amount),
    currency: rule.currency,
    date: new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())),
    description: rule.description ?? 'Recurring',
    categoryId: rule.categoryId,
    source: 'recurring',
    recurringId: rule.id,
  });
}));

/** Process everything due for this user now (the worker also does this daily at 06:00). */
r.post('/process', h(async (req) => processRecurring(req.user.id)));

export default r;
