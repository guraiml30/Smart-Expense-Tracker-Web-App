/**
 * Idempotent demo data: demo@spendwise.dev / demo1234 (base currency INR).
 * ~6 months of realistic transactions (salary, rent, food delivery, cabs, groceries, subscriptions,
 * a few USD purchases), budgets (one close to its limit), recurring rules and learned rules.
 */
import bcrypt from 'bcryptjs';
import { Prisma, TxnType } from '@prisma/client';
import { prisma } from './db';
import { convert, FALLBACK_RATES } from './lib/fx';
import { nextOccurrence } from './lib/recurring';
import { createDefaultCategories, checkBudgets } from './services';

let seed = 7;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32);
const between = (a: number, b: number) => Math.round((a + rnd() * (b - a)) / 5) * 5;
const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
const day = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d));

// [description, category, min, max, times per month]
const VARIABLE: [string[], string, number, number, number][] = [
  [['UPI/SWIGGY/Order', 'ZOMATO ORDER', 'Swiggy Instamart'], 'Food', 180, 650, 9],
  [['Starbucks Coffee', 'Third Wave Coffee', 'Chai Point'], 'Food', 120, 420, 4],
  [['UBER TRIP', 'OLA CABS', 'Rapido Bike'], 'Transport', 60, 420, 8],
  [['HPCL Petrol Pump', 'FASTAG Recharge'], 'Transport', 300, 1500, 1],
  [['BigBasket Order', 'Blinkit', 'Zepto', 'DMart'], 'Groceries', 350, 2200, 4],
  [['AMAZON PAY', 'Flipkart', 'Myntra'], 'Shopping', 400, 3500, 2],
  [['BookMyShow', 'PVR Cinemas'], 'Entertainment', 300, 900, 1],
  [['Apollo Pharmacy', '1mg order'], 'Health', 150, 900, 1],
  [['Airtel Postpaid', 'Jio Recharge'], 'Bills & Utilities', 399, 599, 1],
  [['BESCOM Electricity Bill'], 'Bills & Utilities', 900, 2200, 1],
];

async function main() {
  const email = 'demo@spendwise.dev';
  if (await prisma.user.findUnique({ where: { email } })) {
    console.log('[seed] demo user already present');
    return;
  }
  for (const [quote, rate] of Object.entries(FALLBACK_RATES)) {
    await prisma.fxRate.upsert({ where: { quote }, update: {}, create: { quote, rate } });
  }
  const user = await prisma.user.create({ data: { email, name: 'Demo User', currency: 'INR', password: await bcrypt.hash('demo1234', 10) } });
  await createDefaultCategories(user.id);
  const cats = await prisma.category.findMany({ where: { userId: user.id } });
  const cat = (name: string) => cats.find((c) => c.name === name)!.id;

  const now = new Date();
  const today = day(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());

  // recurring rules (their past occurrences are generated below with recurringId set)
  const RULES: { description: string; type: TxnType; pattern: string; amount: number; currency: string; category: string }[] = [
    { description: 'ACME TECHNOLOGIES SALARY', type: 'INCOME', pattern: 'monthly:last', amount: 85000, currency: 'INR', category: 'Salary' },
    { description: 'House Rent - Landlord', type: 'EXPENSE', pattern: 'monthly:1', amount: 18000, currency: 'INR', category: 'Housing' },
    { description: 'Netflix Subscription', type: 'EXPENSE', pattern: 'monthly:15', amount: 649, currency: 'INR', category: 'Subscriptions' },
    { description: 'Spotify Premium', type: 'EXPENSE', pattern: 'monthly:20', amount: 119, currency: 'INR', category: 'Subscriptions' },
    { description: 'Cult.fit Membership', type: 'EXPENSE', pattern: 'monthly:5', amount: 1500, currency: 'INR', category: 'Health' },
    { description: 'AWS Cloud Bill', type: 'EXPENSE', pattern: 'monthly:3', amount: 12, currency: 'USD', category: 'Software & Cloud' },
  ];

  const txns: Prisma.TransactionCreateManyInput[] = [];
  const add = (t: { type: TxnType; amount: number; currency?: string; date: Date; description: string; category: string; source?: 'manual' | 'csv' | 'recurring'; recurringId?: string; auto?: boolean }) => {
    if (t.date > today) return;
    const currency = t.currency ?? 'INR';
    const fx = convert(t.amount, currency, 'INR');
    txns.push({
      userId: user.id, type: t.type, amount: t.amount, currency, fxRate: fx.rate, amountBase: fx.amount, date: t.date,
      description: t.description, categoryId: cat(t.category), autoCategory: !!t.auto, source: t.source ?? 'manual', recurringId: t.recurringId,
      importHash: t.recurringId ? `rec:${t.recurringId}:${t.date.toISOString().slice(0, 10)}` : undefined,
    });
  };

  const start = day(now.getUTCFullYear(), now.getUTCMonth() - 5, 1);
  for (const r of RULES) {
    const rule = await prisma.recurringRule.create({
      data: { userId: user.id, type: r.type, pattern: r.pattern, amount: r.amount, currency: r.currency, description: r.description, categoryId: cat(r.category), nextRun: today },
    });
    let d = nextOccurrence(r.pattern, start, true);
    let last: Date | null = null;
    while (d <= today) {
      add({ type: r.type, amount: r.amount, currency: r.currency, date: d, description: r.description, category: r.category, source: 'recurring', recurringId: rule.id });
      last = d;
      d = nextOccurrence(r.pattern, d);
    }
    await prisma.recurringRule.update({ where: { id: rule.id }, data: { nextRun: d, lastRun: last } });
  }

  for (let mo = 0; mo < 6; mo++) {
    const y = start.getUTCFullYear();
    const m = start.getUTCMonth() + mo;
    const dim = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const isCurrent = mo === 5;
    for (const [descs, category, min, max, times] of VARIABLE) {
      // current month: food runs hot so the Food budget shows a warning
      const n = isCurrent && category === 'Food' ? times + 3 : times;
      for (let i = 0; i < n; i++) add({ type: 'EXPENSE', amount: between(min, max), date: day(y, m, 1 + Math.floor(rnd() * dim)), description: pick(descs), category, auto: rnd() < 0.3 });
    }
    if (mo % 2 === 0) add({ type: 'INCOME', amount: between(8000, 20000), date: day(y, m, 10 + Math.floor(rnd() * 10)), description: 'Upwork freelance payout', category: 'Freelance' });
    add({ type: 'INCOME', amount: between(150, 600), date: day(y, m, 28), description: 'Savings A/c Interest', category: 'Interest' });
    if (mo === 2) add({ type: 'EXPENSE', amount: 49, currency: 'USD', date: day(y, m, 12), description: 'Udemy course purchase', category: 'Education' });
    if (mo === 3) add({ type: 'EXPENSE', amount: between(6000, 9000), date: day(y, m, 18), description: 'IndiGo flight BLR-DEL', category: 'Travel' });
  }
  await prisma.transaction.createMany({ data: txns, skipDuplicates: true });

  await prisma.budget.createMany({
    data: [
      { userId: user.id, categoryId: null, period: 'monthly', amount: 45000, currency: 'INR' },
      { userId: user.id, categoryId: cat('Food'), period: 'monthly', amount: 5500, currency: 'INR' },
      { userId: user.id, categoryId: cat('Shopping'), period: 'monthly', amount: 5000, currency: 'INR' },
      { userId: user.id, categoryId: cat('Transport'), period: 'monthly', amount: 3500, currency: 'INR' },
      { userId: user.id, categoryId: cat('Entertainment'), period: 'weekly', amount: 800, currency: 'INR' },
    ],
  });
  await prisma.categoryRule.create({ data: { userId: user.id, keyword: 'chaipoint', categoryId: cat('Food') } });
  await checkBudgets(user.id);
  console.log(`[seed] demo@spendwise.dev / demo1234 → ${txns.length} transactions, ${RULES.length} recurring rules, 5 budgets`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
