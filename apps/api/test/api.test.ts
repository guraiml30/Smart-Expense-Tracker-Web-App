// HTTP-level checks with Supertest that need no database (auth guard, validation, 404s).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import jwt from 'jsonwebtoken';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL ??= 'postgresql://x:y@127.0.0.1:1/none';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { createApp } = require('../src/app');
const app = createApp();

describe('API (no DB)', () => {
  it('rejects unauthenticated requests', async () => {
    const r = await request(app).get('/transactions');
    assert.equal(r.status, 401);
  });

  it('rejects a forged token', async () => {
    const bad = jwt.sign({ id: 'u1', email: 'a@b.c' }, 'wrong-secret');
    const r = await request(app).get('/budgets').set('Authorization', `Bearer ${bad}`);
    assert.equal(r.status, 401);
  });

  it('validates register input with Zod before touching the DB', async () => {
    const r = await request(app).post('/auth/register').send({ email: 'not-an-email', password: '123' });
    assert.equal(r.status, 400);
    assert.equal(r.body.error, 'validation');
    assert.match(r.body.message, /email/i);
  });

  it('returns JSON 404 for unknown routes', async () => {
    const r = await request(app).get('/nope');
    assert.equal(r.status, 404);
    assert.equal(r.body.error, 'not_found');
  });
});
