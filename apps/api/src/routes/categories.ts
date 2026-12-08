import { Router } from 'express';
import { z } from 'zod';
import { prisma, num } from '../db';
import { HttpError, h } from '../lib/http';
import { periodWindow } from '../lib/periods';
import { invalidateCategorizer } from '../services';

const r = Router();

const CategorySchema = z.object({
  name: z.string().trim().min(1).max(40),
  type: z.enum(['EXPENSE', 'INCOME']),
  icon: z.string().max(8).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
});

r.get('/', h(async (req) => {
  const userId = req.user.id;
  const { start, end } = periodWindow('monthly', new Date());
  const [cats, month] = await Promise.all([
    prisma.category.findMany({ where: { userId }, include: { _count: { select: { txns: true } } }, orderBy: [{ type: 'asc' }, { name: 'asc' }] }),
    prisma.transaction.groupBy({ by: ['categoryId'], where: { userId, date: { gte: start, lt: end } }, _sum: { amountBase: true } }),
  ]);
  const spent = new Map(month.map((m) => [m.categoryId, num(m._sum.amountBase)]));
  return cats.map((c) => ({ ...c, thisMonth: spent.get(c.id) ?? 0 }));
}));

r.post('/', h(async (req) => {
  const body = CategorySchema.parse(req.body);
  const c = await prisma.category.create({ data: { ...body, userId: req.user.id } });
  invalidateCategorizer(req.user.id);
  return c;
}));

r.patch('/:id', h(async (req) => {
  const body = CategorySchema.partial().parse(req.body);
  const { count } = await prisma.category.updateMany({ where: { id: req.params.id, userId: req.user.id }, data: body });
  if (!count) throw new HttpError(404, 'Category not found');
  invalidateCategorizer(req.user.id);
  return prisma.category.findUnique({ where: { id: req.params.id } });
}));

r.delete('/:id', h(async (req) => {
  const { count } = await prisma.category.deleteMany({ where: { id: req.params.id, userId: req.user.id } });
  if (!count) throw new HttpError(404, 'Category not found');
  invalidateCategorizer(req.user.id);
  return { ok: true };
}));

/** Learned "keyword → category" rules (created automatically when you re-categorise). */
r.get('/rules', h(async (req) => prisma.categoryRule.findMany({ where: { userId: req.user.id }, include: { category: true }, orderBy: { createdAt: 'desc' } })));

r.post('/rules', h(async (req) => {
  const body = z.object({ keyword: z.string().trim().min(2).max(60), categoryId: z.string() }).parse(req.body);
  const cat = await prisma.category.findFirst({ where: { id: body.categoryId, userId: req.user.id } });
  if (!cat) throw new HttpError(400, 'Unknown category');
  const rule = await prisma.categoryRule.upsert({
    where: { userId_keyword: { userId: req.user.id, keyword: body.keyword.toLowerCase() } },
    update: { categoryId: cat.id },
    create: { userId: req.user.id, keyword: body.keyword.toLowerCase(), categoryId: cat.id },
  });
  invalidateCategorizer(req.user.id);
  return rule;
}));

r.delete('/rules/:id', h(async (req) => {
  await prisma.categoryRule.deleteMany({ where: { id: req.params.id, userId: req.user.id } });
  invalidateCategorizer(req.user.id);
  return { ok: true };
}));

export default r;
