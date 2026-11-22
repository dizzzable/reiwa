import { afterEach, describe, expect, it } from 'vitest';
import express from 'express';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

import { loadConfig } from '../../src/core/config/index.js';
import {
  RATE_LIMITS,
  createApiLimiter,
  parseTrustProxy,
  rateLimitConfigFor,
  setRateLimitMultiplier,
} from '../../src/api/middleware/rate-limit.js';

async function withApp(
  limiter: express.RequestHandler,
  run: (call: (user?: string) => Promise<number>) => Promise<void>,
): Promise<void> {
  const app = express();
  app.use((req, _res, next) => {
    const user = req.header('x-test-user');
    req.webSession = user ? ({ userId: user } as never) : null;
    next();
  });
  app.use('/api', limiter);
  app.get('/api/v1/ping', (_req, res) => {
    res.status(200).end();
  });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const call = async (user?: string): Promise<number> => {
    const response = await fetch(`http://127.0.0.1:${port}/api/v1/ping`, {
      headers: user ? { 'x-test-user': user } : {},
    });
    return response.status;
  };
  try {
    await run(call);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('the general API budget', () => {
  it('counts a signed-in customer on their own budget, not on the address they share', async () => {
    await withApp(createApiLimiter(2), async (call) => {
      expect([await call('user-a'), await call('user-a'), await call('user-a')]).toEqual([200, 200, 429]);
      expect([await call('user-b'), await call('user-b')]).toEqual([200, 200]);
      expect([await call(), await call(), await call()]).toEqual([200, 200, 429]);
    });
  });

  it('is off at 0', async () => {
    await withApp(createApiLimiter(0), async (call) => {
      const statuses: number[] = [];
      for (let attempt = 0; attempt < 5; attempt += 1) statuses.push(await call());
      expect(statuses).toEqual([200, 200, 200, 200, 200]);
    });
  });

  it('allows 600 a minute unless the operator sets another number', () => {
    expect(loadConfig({ NODE_ENV: 'test' }).REIWA_RATE_LIMIT_API_PER_MINUTE).toBe(600);
    expect(
      loadConfig({ NODE_ENV: 'test', REIWA_RATE_LIMIT_API_PER_MINUTE: '0' }).REIWA_RATE_LIMIT_API_PER_MINUTE,
    ).toBe(0);
    expect(
      loadConfig({ NODE_ENV: 'test', REIWA_RATE_LIMIT_API_PER_MINUTE: '1500' }).REIWA_RATE_LIMIT_API_PER_MINUTE,
    ).toBe(1500);
  });
});

describe('the per-route budgets', () => {
  afterEach(() => setRateLimitMultiplier(1));

  it('grow with REIWA_RATE_LIMIT_MULTIPLIER, rounded up', () => {
    expect(loadConfig({ NODE_ENV: 'test' }).REIWA_RATE_LIMIT_MULTIPLIER).toBe(1);
    expect(loadConfig({ NODE_ENV: 'test', REIWA_RATE_LIMIT_MULTIPLIER: '2.5' }).REIWA_RATE_LIMIT_MULTIPLIER).toBe(2.5);
    setRateLimitMultiplier(2.5);
    expect(rateLimitConfigFor('login').maxAttempts).toBe(Math.ceil(RATE_LIMITS.login.maxAttempts * 2.5));
    expect(rateLimitConfigFor('botSignin').maxAttempts).toBe(Math.ceil(RATE_LIMITS.botSignin.maxAttempts * 2.5));
    expect(rateLimitConfigFor('login').windowSeconds).toBe(RATE_LIMITS.login.windowSeconds);
  });

  it('never drop below the shipped numbers', () => {
    setRateLimitMultiplier(0.5);
    expect(rateLimitConfigFor('login').maxAttempts).toBe(RATE_LIMITS.login.maxAttempts);
    setRateLimitMultiplier(undefined);
    expect(rateLimitConfigFor('login').maxAttempts).toBe(RATE_LIMITS.login.maxAttempts);
  });
});

describe('REIWA_TRUST_PROXY', () => {
  it('is one hop unless set; otherwise a hop count, a switch, or a list of proxy addresses', () => {
    expect(parseTrustProxy(undefined)).toBe(1);
    expect(parseTrustProxy('  ')).toBe(1);
    expect(parseTrustProxy('2')).toBe(2);
    expect(parseTrustProxy('true')).toBe(true);
    expect(parseTrustProxy('false')).toBe(false);
    expect(parseTrustProxy('loopback, 10.0.0.0/8')).toBe('loopback, 10.0.0.0/8');
  });
});
