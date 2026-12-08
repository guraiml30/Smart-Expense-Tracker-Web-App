import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { prisma } from './db';
import { auth, errorHandler } from './lib/http';
import authRoutes from './routes/auth';
import categories from './routes/categories';
import transactions from './routes/transactions';
import budgets from './routes/budgets';
import recurring from './routes/recurring';
import reports from './routes/reports';
import imports from './routes/imports';
import { fx, me, notifications } from './routes/misc';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1); // behind nginx
  app.use(helmet());
  app.use(cors({ origin: (process.env.WEB_ORIGIN ?? 'http://localhost:5173').split(','), credentials: true }));
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  if (process.env.NODE_ENV !== 'test') app.use(morgan('tiny'));
  app.use(rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: true, legacyHeaders: false }));

  app.get('/health', (_req, res) => {
    prisma.$queryRaw`SELECT 1`
      .then(() => res.json({ ok: true, service: 'api', time: new Date().toISOString() }))
      .catch(() => res.status(503).json({ ok: false, service: 'api', error: 'database unavailable' }));
  });

  app.use('/auth', authRoutes);
  app.use('/categories', auth, categories);
  app.use('/transactions', auth, transactions);
  app.use('/budgets', auth, budgets);
  app.use('/recurring', auth, recurring);
  app.use('/reports', auth, reports);
  app.use('/import', auth, imports);
  app.use('/notifications', auth, notifications);
  app.use('/me', auth, me);
  app.use('/fx', auth, fx);

  app.use((_req, res) => res.status(404).json({ error: 'not_found', message: 'No such endpoint' }));
  app.use(errorHandler);
  return app;
}
