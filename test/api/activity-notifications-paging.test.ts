import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { ActivityNamespace } from '../../src/infrastructure/admin-client/namespaces/activity.js';

/**
 * B2 (BFF half) — the notification feed forwards the cabinet's page.
 *
 * The panel took the first fifty rows and the BFF dropped the `page`/`limit`
 * the SPA already sent, so every "next page" was the same first fifty. The
 * namespace builds the panel URL from a sanitised page/limit now; the values
 * come from the route, which parses them rather than forwarding raw query text
 * (asserted on the source at the bottom, because that is where the parsing is).
 */

function recordingTransport(): {
  readonly namespace: ActivityNamespace;
  readonly calls: Array<{ readonly method: string; readonly path: string }>;
} {
  const calls: Array<{ readonly method: string; readonly path: string }> = [];
  const transport = {
    request: async (method: string, path: string) => {
      calls.push({ method, path });
      return { notifications: [], total: 0 };
    },
  };
  return { namespace: new ActivityNamespace(transport as never), calls };
}

describe('ActivityNamespace.getNotifications', () => {
  it('forwards the page and the size the cabinet asked for', async () => {
    const { namespace, calls } = recordingTransport();

    await namespace.getNotifications({ userId: 'user-1' }, { page: 3, limit: 20 });

    expect(calls).toEqual([
      {
        method: 'GET',
        path: '/api/internal/user/notifications?userId=user-1&page=3&limit=20',
      },
    ]);
  });

  it('encodes the history boundary as one parameter for both kinds of activity', async () => {
    const { namespace, calls } = recordingTransport();
    const cursor = 'next|2026-12-27T00:00:00.000Z|same&userId=other';
    await namespace.getNotifications({ userId: 'owner' }, { page: 2, limit: 20, cursor });
    await namespace.getTransactions({ userId: 'owner' }, { page: 2, limit: 20, cursor, status: 'PENDING' });
    for (const { path } of calls) {
      const query = new URL(path, 'https://local.invalid').searchParams;
      expect(query.getAll('userId')).toEqual(['owner']);
      expect(query.get('cursor')).toBe(cursor);
    }
    expect(calls).toHaveLength(2);
  });

  it('sends only the identity when no page was asked for', async () => {
    const { namespace, calls } = recordingTransport();

    await namespace.getNotifications({ telegramId: '12345' });

    expect(calls[0]?.path).toBe('/api/internal/user/notifications?telegramId=12345');
  });

  it('drops values that are not positive integers', async () => {
    const { namespace, calls } = recordingTransport();

    await namespace.getNotifications({ userId: 'user-1' }, { page: 0, limit: -5 });

    expect(calls[0]?.path).toBe('/api/internal/user/notifications?userId=user-1');
  });
});

describe('the route parses the query instead of forwarding it raw', () => {
  it('reads page and limit through readPositiveInteger for both feeds', () => {
    const source = readFileSync(
      new URL('../../src/api/routes/activity.ts', import.meta.url),
      'utf8',
    );
    const notifications = source.slice(
      source.indexOf('/activity/notifications"'),
      source.indexOf('/activity/notifications/preferences'),
    );
    expect(notifications).toContain('readPositiveInteger(req.query["page"])');
    expect(notifications).toContain('readPositiveInteger(req.query["limit"])');
    // The raw query object is never handed to the panel.
    expect(notifications).not.toContain('req.query,');
  });
});
