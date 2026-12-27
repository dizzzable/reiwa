import express from 'express';
import http from 'node:http';

import { describe, expect, it, vi } from 'vitest';

import { createActivityRouter } from '../../src/api/routes/activity.js';
import { ActivityNamespace } from '../../src/infrastructure/admin-client/namespaces/activity.js';

/**
 * Payment history is paged now.
 *
 * The screen has always asked for a page and a size
 * (`lib/api-client/activity.ts` sends `page`/`limit`) and this route dropped
 * both, so every page was the same first fifty rows: a subscriber with more
 * payments than that had a history that simply ended, and no way to look at
 * only the refunds. These tests pin the three values the cabinet sends —
 * `page`, `limit`, `status` — and what happens to a value that is not one.
 */

interface TransactionsCall {
  readonly identity: unknown;
  readonly query: unknown;
}

function makeApp(calls: TransactionsCall[]): express.Express {
  const app = express();
  app.use((req, _res, next) => {
    req.webSession = {
      userId: 'user-1',
      createdAt: Date.now(),
      ip: '127.0.0.1',
      lastActivity: Date.now(),
    };
    req.webSessionId = 'session-1';
    next();
  });
  const activity = {
    getTransactions: async (identity: unknown, query: unknown) => {
      calls.push({ identity, query });
      return { transactions: [], total: 0, page: 1, limit: 50 };
    },
  };
  app.use(
    '/api/v1',
    createActivityRouter({
      adminClient: { activity } as never,
      sessionStore: null,
      config: { NODE_ENV: 'test' } as never,
    }),
  );
  return app;
}

async function get(app: express.Express, path: string): Promise<unknown> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as { port: number };
  try {
    return await new Promise((resolve, reject) => {
      const request = http.request({ host: '127.0.0.1', port, path, method: 'GET' }, (response) => {
        let payload = '';
        response.on('data', (chunk) => (payload += chunk));
        response.on('end', () => resolve(JSON.parse(payload) as unknown));
      });
      request.on('error', reject);
      request.end();
    });
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

describe('payment history paging through the cabinet', () => {
  it('forwards page, limit and status to the panel', async () => {
    const calls: TransactionsCall[] = [];
    await get(makeApp(calls), '/api/v1/activity/transactions?page=2&limit=20&status=REFUNDED');

    expect(calls).toEqual([
      {
        identity: { userId: 'user-1' },
        query: { page: 2, limit: 20, status: 'REFUNDED' },
      },
    ]);
  });

  it('forwards a single cursor and refuses ambiguous or oversized boundaries', async () => {
    const calls: TransactionsCall[] = [];
    const app = makeApp(calls);
    const cursor = 'next|2026-12-27T00:00:00.000Z|tx1';
    await get(app, '/api/v1/activity/transactions?page=2&cursor=' + encodeURIComponent(cursor));
    await get(app, '/api/v1/activity/transactions?page=2&cursor=a&cursor=b');
    await get(app, '/api/v1/activity/transactions?page=2&cursor=' + 'x'.repeat(321));
    expect(calls).toEqual([{ identity: { userId: 'user-1' }, query: { page: 2, cursor } }]);
  });

  it('drops a value that is not a page number or a known state', async () => {
    // The panel validates these (`InternalTransactionListQueryDto`) and answers
    // 400 to anything else. Forwarding a typo would turn "show my refunds" into
    // a broken screen, so the route sends nothing and the panel applies its own
    // default.
    const calls: TransactionsCall[] = [];
    await get(makeApp(calls), '/api/v1/activity/transactions?page=zero&limit=-5&status=DELETED');

    expect(calls).toEqual([{ identity: { userId: 'user-1' }, query: {} }]);
  });

  it('answers an empty page with a total when no client is configured', async () => {
    // An unreachable panel must still leave the screen with a shape it reads:
    // `transactions` for the list, `total` for "is there another page".
    const app = express();
    app.use((req, _res, next) => {
      req.webSession = {
        userId: 'user-1',
        createdAt: Date.now(),
        ip: '127.0.0.1',
        lastActivity: Date.now(),
      };
      req.webSessionId = 'session-1';
      next();
    });
    app.use(
      '/api/v1',
      createActivityRouter({
        adminClient: null,
        sessionStore: null,
        config: { NODE_ENV: 'test' } as never,
      }),
    );

    expect(await get(app, '/api/v1/activity/transactions')).toEqual({
      transactions: [],
      total: 0,
    });
  });
});

describe('ActivityNamespace forwards paging', () => {
  it('builds the query with the identity and the page', async () => {
    const paths: string[] = [];
    const namespace = new ActivityNamespace({
      request: async (_method: string, path: string) => {
        paths.push(path);
        return { transactions: [] };
      },
    } as never);

    await namespace.getTransactions({ userId: 'user-1' }, { page: 3, limit: 10, status: 'PENDING' });
    await namespace.getTransactions({ telegramId: '12345' });

    expect(paths).toEqual([
      '/api/internal/user/transactions?userId=user-1&page=3&limit=10&status=PENDING',
      '/api/internal/user/transactions?telegramId=12345',
    ]);
  });

  it('never forwards a state the ledger cannot answer with', async () => {
    const paths: string[] = [];
    const namespace = new ActivityNamespace({
      request: async (_method: string, path: string) => {
        paths.push(path);
        return { transactions: [] };
      },
    } as never);

    await namespace.getTransactions({ userId: 'user-1' }, { status: 'DELETED', page: 0, limit: 1.5 });

    expect(paths).toEqual(['/api/internal/user/transactions?userId=user-1']);
  });
});
