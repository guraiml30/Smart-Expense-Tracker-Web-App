import { Router } from 'express';
import { z } from 'zod';
import { prisma, num } from '../db';
import { h } from '../lib/http';
import { CURRENCIES, convert } from '../lib/fx';
import { getRates } from '../services';

export const notifications = Router();

notifications.get('/', h(async (req) => {
  const [items, unread] = await Promise.all([
    prisma.notification.findMany({ where: { userId: req.user.id }, orderBy: { createdAt: 'desc' }, take: 30 }),
    prisma.notification.count({ where: { userId: req.user.id, read: false } }),
  ]);
  return { items, unread };
}));
notifications.post('/read-all', h(async (req) => ({ updated: (await prisma.notification.updateMany({ where: { userId: req.user.id, read: false }, data: { read: true } })).count })));
notifications.post('/:id/read', h(async (req) => {
  await prisma.notification.updateMany({ where: { id: req.params.id, userId: req.user.id }, data: { read: true } });
  return { ok: true };
}));

export const me = Router();

me.get('/', h(async (req) => {
  const u = await prisma.user.findUniqueOrThrow({ where: { id: req.user.id }, include: { _count: { select: { txns: true, categories: true, budgets: true, recurring: true } } } });
  return { id: u.id, email: u.email, name: u.name, currency: u.currency, createdAt: u.createdAt, counts: u._count };
}));

/** Changing the base currency re-values every transaction at current rates so reports stay consistent. */
me.patch('/', h(async (req) => {
  const body = z.object({ name: z.string().max(80).optional(), currency: z.enum(CURRENCIES).optional() }).parse(req.body);
  const userId = req.user.id;
  const cur = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  let revalued = 0;
  if (body.currency && body.currency !== cur.currency) {
    const rates = await getRates();
    const txns = await prisma.transaction.findMany({ where: { userId }, select: { id: true, amount: true, currency: true } });
    await prisma.$transaction(
      txns.map((t) => {
        const fx = convert(num(t.amount), t.currency, body.currency!, rates);
        return prisma.transaction.update({ where: { id: t.id }, data: { fxRate: fx.rate, amountBase: fx.amount } });
      }),
    );
    revalued = txns.length;
  }
  const u = await prisma.user.update({ where: { id: userId }, data: body });
  return { id: u.id, email: u.email, name: u.name, currency: u.currency, revalued };
}));

export const fx = Router();
fx.get('/rates', h(async () => {
  const rates = await getRates();
  const updated = await prisma.fxRate.findFirst({ orderBy: { updatedAt: 'desc' } });
  return { base: 'USD', rates: Object.fromEntries(CURRENCIES.map((c) => [c, rates[c]])), updatedAt: updated?.updatedAt ?? null, currencies: CURRENCIES };
}));
