import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { createApp } = require('../server/index.cjs');
const { readLimit, DEFAULT_LIMITS } = require('../server/aiGate.cjs');

const JPEG_B64 = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]).toString('base64');

/** Tokens the fake verifier accepts: "good-<uid>", "unverified-<uid>", "anon-<uid>". */
async function fakeVerify(token: string) {
  const [kind, uid] = token.split('-');
  if (kind === 'good') return { uid, email_verified: true, firebase: { sign_in_provider: 'google.com' } };
  if (kind === 'unverified') return { uid, email_verified: false, firebase: { sign_in_provider: 'password' } };
  if (kind === 'anon') return { uid, firebase: { sign_in_provider: 'anonymous' } };
  throw new Error('auth/argument-error SECRET_VERIFY_DETAIL');
}

const aiClient = {
  models: {
    generateContent: async () => ({ text: JSON.stringify({ description: 'A test picture.', tags: ['test'] }) }),
  },
};

function app(env: Record<string, string> = {}, clock?: () => number) {
  return createApp({
    env: { GEMINI_API_KEY: 'test-placeholder', ...env },
    aiClient,
    listModels: async () => [],
    verifyIdToken: fakeVerify,
    now: clock,
    log: { info: () => {}, warn: () => {} },
  });
}

const describeAs = (a: ReturnType<typeof app>, token?: string) => {
  const req = request(a).post('/api/ai/describe-image');
  return (token ? req.set('Authorization', `Bearer ${token}`) : req).send({ imageBase64: JPEG_B64 });
};

describe('AI needs a signed-in, verified account', () => {
  it('refuses an AI call with no sign-in', async () => {
    const res = await describeAs(app());
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ ok: false, error: 'SIGN_IN_REQUIRED' });
  });

  it('refuses a token that does not verify, without leaking why', async () => {
    const res = await describeAs(app(), 'forged-token');
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('SIGN_IN_REQUIRED');
    expect(JSON.stringify(res.body)).not.toContain('SECRET_VERIFY_DETAIL');
  });

  it('refuses an account whose email is not confirmed, and guest accounts', async () => {
    const unverified = await describeAs(app(), 'unverified-u1');
    expect(unverified.status).toBe(403);
    expect(unverified.body.error).toBe('EMAIL_NOT_VERIFIED');
    const anon = await describeAs(app(), 'anon-u2');
    expect(anon.status).toBe(401);
    expect(anon.body.error).toBe('SIGN_IN_REQUIRED');
  });

  it('serves a verified account', async () => {
    const res = await describeAs(app(), 'good-u1');
    expect(res.status).toBe(200);
    expect(res.body.data.description).toBe('A test picture.');
  });

  it('gates AI raw develop too, but not the model status or raw diagnostics', async () => {
    const a = app();
    const develop = await request(a).post('/api/raw/develop').attach('file', Buffer.from('x'), 'a.cr3');
    expect(develop.status).toBe(401);
    expect((await request(a).get('/api/ai/models')).status).toBe(200);
    expect((await request(a).get('/api/raw/diag')).status).toBe(200);
  });

  it('can be switched off for the desktop app’s own local server', async () => {
    const res = await describeAs(app({ AI_REQUIRE_SIGNIN: 'false' }));
    expect(res.status).toBe(200);
  });
});

describe('daily AI limits', () => {
  it('stops one person at their daily limit and lets them in again the next day', async () => {
    let t = Date.parse('2026-12-11T10:00:00Z');
    const a = app({ AI_DAILY_LIMIT_PER_USER: '2' }, () => t);
    expect((await describeAs(a, 'good-u1')).status).toBe(200);
    expect((await describeAs(a, 'good-u1')).status).toBe(200);
    const third = await describeAs(a, 'good-u1');
    expect(third.status).toBe(429);
    expect(third.body.error).toBe('DAILY_LIMIT_REACHED');
    // Someone else still has their own allowance.
    expect((await describeAs(a, 'good-u2')).status).toBe(200);
    t = Date.parse('2026-12-12T00:00:01Z');
    expect((await describeAs(a, 'good-u1')).status).toBe(200);
  });

  it('stops everyone once the whole server reaches its daily cap', async () => {
    const a = app({ AI_DAILY_LIMIT_PER_USER: '10', AI_DAILY_LIMIT_TOTAL: '2' });
    expect((await describeAs(a, 'good-u1')).status).toBe(200);
    expect((await describeAs(a, 'good-u2')).status).toBe(200);
    const res = await describeAs(a, 'good-u3');
    expect(res.status).toBe(429);
    expect(res.body.error).toBe('AI_BUSY_TODAY');
  });

  it('refused calls do not use up the allowance', async () => {
    const a = app({ AI_DAILY_LIMIT_PER_USER: '1' });
    await describeAs(a, 'unverified-u1');
    await describeAs(a);
    expect((await describeAs(a, 'good-u1')).status).toBe(200);
  });

  it('ignores blank or nonsense limit settings', () => {
    expect(readLimit(undefined, 7)).toBe(7);
    expect(readLimit('', 7)).toBe(7);
    expect(readLimit('abc', 7)).toBe(7);
    expect(readLimit('0', 7)).toBe(7);
    expect(readLimit('-3', 7)).toBe(7);
    expect(readLimit('12', 7)).toBe(12);
    expect(DEFAULT_LIMITS.perUser).toBeGreaterThan(0);
    expect(DEFAULT_LIMITS.total).toBeGreaterThan(DEFAULT_LIMITS.perUser);
  });
});
