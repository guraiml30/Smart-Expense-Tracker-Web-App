import type { NextFunction, Request, RequestHandler, Response } from 'express';
import jwt from 'jsonwebtoken';
import { ZodError } from 'zod';
import { Prisma } from '@prisma/client';

export const JWT_SECRET = process.env.JWT_SECRET || 'spendwise-dev-secret-change-me';

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export interface AuthedRequest extends Request {
  user: { id: string; email: string };
}

/** Wraps async route handlers so thrown errors reach the error middleware. */
export const h =
  (fn: (req: AuthedRequest, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req as AuthedRequest, res)
      .then((out) => {
        if (out !== undefined && !res.headersSent) res.json(out);
      })
      .catch(next);
  };

export function signToken(user: { id: string; email: string }) {
  return jwt.sign({ id: user.id, email: user.email }, JWT_SECRET, { expiresIn: '7d' });
}

export const COOKIE = {
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: process.env.COOKIE_SECURE === 'true',
  maxAge: 7 * 24 * 3600 * 1000,
  path: '/',
};

/** JWT from the httpOnly cookie (browser) or an Authorization: Bearer header (API clients/tests). */
export function auth(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : req.cookies?.token;
  if (!token) return res.status(401).json({ error: 'unauthorized', message: 'Please sign in' });
  try {
    const payload = jwt.verify(token, JWT_SECRET) as { id: string; email: string };
    (req as AuthedRequest).user = { id: payload.id, email: payload.email };
    next();
  } catch {
    res.status(401).json({ error: 'unauthorized', message: 'Session expired, please sign in again' });
  }
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ZodError) {
    return res.status(400).json({
      error: 'validation',
      message: err.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
      issues: err.issues,
    });
  }
  if (err instanceof HttpError) return res.status(err.status).json({ error: 'error', message: err.message });
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') return res.status(409).json({ error: 'conflict', message: 'That already exists' });
    if (err.code === 'P2025') return res.status(404).json({ error: 'not_found', message: 'Not found' });
  }
  if ((err as { code?: string })?.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'too_large', message: 'File is too large' });
  console.error(err);
  res.status(500).json({ error: 'server', message: 'Something went wrong' });
}

/** Parse "YYYY-MM-DD" or ISO into a UTC Date at midnight; rejects garbage. */
export function toDay(s: string): Date {
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) throw new HttpError(400, `Invalid date "${s}" (use YYYY-MM-DD)`);
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (isNaN(d.getTime()) || d.getUTCMonth() !== +m[2] - 1) throw new HttpError(400, `Invalid date "${s}"`);
  return d;
}
