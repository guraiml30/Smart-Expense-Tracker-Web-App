/**
 * Background worker (separate container):
 *   05:30  refresh FX rates from the free ECB feed
 *   06:00  realise due recurring rules (catches up any missed days)
 *   06:15  check budgets for every user → "80% used" / "exceeded" notifications
 * It also runs everything once at start-up, so a laptop that was asleep at 06:00 still catches up.
 * Times use WORKER_TZ (default Asia/Kolkata).
 */
import cron from 'node-cron';
import { prisma } from './db';
import { checkBudgets, processRecurring, refreshRates } from './services';

const tz = process.env.WORKER_TZ ?? 'Asia/Kolkata';
const log = (...a: unknown[]) => console.log(`[worker ${new Date().toISOString()}]`, ...a);

async function fxJob() {
  try {
    log('fx refreshed', await refreshRates());
  } catch (e) {
    log('fx refresh skipped (offline?), using stored/fallback rates:', (e as Error).message);
  }
}

async function recurringJob() {
  log('recurring', await processRecurring());
}

async function budgetJob() {
  const users = await prisma.user.findMany({ where: { budgets: { some: {} } }, select: { id: true } });
  for (const u of users) await checkBudgets(u.id);
  log(`budgets checked for ${users.length} users`);
}

const safe = (name: string, fn: () => Promise<void>) => () => fn().catch((e) => log(`${name} failed:`, e));

cron.schedule('30 5 * * *', safe('fx', fxJob), { timezone: tz });
cron.schedule('0 6 * * *', safe('recurring', recurringJob), { timezone: tz });
cron.schedule('15 6 * * *', safe('budgets', budgetJob), { timezone: tz });

(async () => {
  log(`started (timezone ${tz})`);
  await safe('fx', fxJob)();
  await safe('recurring', recurringJob)();
  await safe('budgets', budgetJob)();
})();

const stop = async () => {
  await prisma.$disconnect();
  process.exit(0);
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
