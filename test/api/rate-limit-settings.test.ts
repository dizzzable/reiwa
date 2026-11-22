import { describe, expect, it } from 'vitest';
import express from 'express';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

import { API_LIMIT_PER_MINUTE_DEFAULT, createApiLimiter } from '../../src/api/middleware/rate-limit.js';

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

  it('ships at 600 requests a minute', () => {
    expect(API_LIMIT_PER_MINUTE_DEFAULT).toBe(600);
  });
});
