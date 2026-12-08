import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../db';
import { COOKIE, HttpError, auth, h, signToken } from '../lib/http';
import { CURRENCIES } from '../lib/fx';
import { createDefaultCategories } from '../services';

const r = Router();
const limiter = rateLimit({ windowMs: 60_000, limit: 10, standardHeaders: true, legacyHeaders: false, message: { error: 'rate_limited', message: 'Too many attempts, try again in a minute' } });

const RegisterSchema = z.object({
  email: z.string().email().max(200),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  name: z.string().max(80).optional(),
  currency: z.enum(CURRENCIES).default('INR'),
});
const LoginSchema = z.object({ email: z.string().email(), password: z.string().min(1) });

const publicUser = (u: { id: string; email: string; name: string | null; currency: string }) => ({ id: u.id, email: u.email, name: u.name, currency: u.currency });

r.post('/register', limiter, h(async (req, res) => {
  const body = RegisterSchema.parse(req.body);
  const email = body.email.toLowerCase();
  if (await prisma.user.findUnique({ where: { email } })) throw new HttpError(409, 'Email already registered');
  const user = await prisma.user.create({ data: { email, name: body.name, currency: body.currency, password: await bcrypt.hash(body.password, 10) } });
  await createDefaultCategories(user.id);
  const token = signToken(user);
  res.cookie('token', token, COOKIE);
  return { token, user: publicUser(user) };
}));

r.post('/login', limiter, h(async (req, res) => {
  const body = LoginSchema.parse(req.body);
  const user = await prisma.user.findUnique({ where: { email: body.email.toLowerCase() } });
  if (!user || !(await bcrypt.compare(body.password, user.password))) throw new HttpError(401, 'Invalid email or password');
  const token = signToken(user);
  res.cookie('token', token, COOKIE);
  return { token, user: publicUser(user) };
}));

r.post('/logout', h(async (_req, res) => {
  res.clearCookie('token', { path: '/' });
  return { ok: true };
}));

r.get('/me', auth, h(async (req) => publicUser(await prisma.user.findUniqueOrThrow({ where: { id: req.user.id } }))));

export default r;
