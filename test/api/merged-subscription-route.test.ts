import { describe, expect, it } from 'vitest';
import express from 'express';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

import { UpstreamError } from '../../src/core/errors/index.js';
import { createMergedSubscriptionHandler, type MergedSubscriptionReader } from '../../src/api/routes/merged-subscription.js';

const TOKEN = 'AbCdEfGhIjKlMnOpQrStUvWxYz012345';

async function call(reader: MergedSubscriptionReader | null, path: string, headers: Record<string, string> = {}) {
  const app = express();
  app.get('/sub/m/:token', createMergedSubscriptionHandler(reader));
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  try {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, { headers, redirect: 'manual' });
    return { status: response.status, body: await response.text(), headers: response.headers };
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('the merged subscription link on the cabinet', () => {
  it('answers an app with the panel\'s merged body and headers, asking as that app', async () => {
    const asked: unknown[] = [];
    const reader: MergedSubscriptionReader = {
      readMergedSubscription: async (_token, clientHeaders) => {
        asked.push(clientHeaders);
        return { body: 'bWVyZ2Vk', headers: { 'subscription-userinfo': 'upload=0; download=1; total=2; expire=0' } };
      },
    };
    const answer = await call(reader, `/sub/m/${TOKEN}`, { 'user-agent': 'Happ/3.1' });
    expect(answer.status).toBe(200);
    expect(answer.body).toBe('bWVyZ2Vk');
    expect(answer.headers.get('subscription-userinfo')).toBe('upload=0; download=1; total=2; expire=0');
    expect(asked).toEqual([{ 'user-agent': 'Happ/3.1' }]);
  });

  it('passes on the device the app named, so Remnawave\'s HWID limit can count it - and nothing else of the request', async () => {
    const asked: unknown[] = [];
    const reader: MergedSubscriptionReader = {
      readMergedSubscription: async (_token, clientHeaders) => {
        asked.push(clientHeaders);
        return { body: 'bWVyZ2Vk', headers: {} };
      },
    };
    // Remnawave's own example of an app that supports the limit
    // (docs.rw/docs/features/hwid-device-limit), beside what else a request carries.
    const device = {
      'user-agent': 'Happ/3.1.0/ios',
      'x-hwid': 'UE42LJXu4DbiCaBv',
      'x-device-os': 'iOS',
      'x-ver-os': '18.3',
      'x-device-model': 'Iphone 14 Pro Max',
    };
    const answer = await call(reader, `/sub/m/${TOKEN}`, {
      ...device,
      cookie: 'reiwa.sid=secret',
      authorization: 'Bearer secret',
      'x-forwarded-for': '203.0.113.7',
      'x-real-ip': '203.0.113.7',
      'x-app-version': '3.1.0',
    });
    expect(answer.status).toBe(200);
    expect(asked).toEqual([device]);
  });

  it('drops a device header that is not one short line of printable ASCII and still answers', async () => {
    const asked: unknown[] = [];
    const reader: MergedSubscriptionReader = {
      readMergedSubscription: async (_token, clientHeaders) => {
        asked.push(clientHeaders);
        return { body: 'bWVyZ2Vk', headers: {} };
      },
    };
    const answer = await call(reader, `/sub/m/${TOKEN}`, {
      'user-agent': 'v2raytun/ios 5.2.1',
      'x-hwid': 'UE42LJXu4DbiCaBv',
      'x-device-model': 'T\u00e9l\u00e9phone',
      'x-device-os': 'a'.repeat(257),
    });
    expect(answer.status).toBe(200);
    expect(asked).toEqual([{ 'user-agent': 'v2raytun/ios 5.2.1', 'x-hwid': 'UE42LJXu4DbiCaBv' }]);
  });

  it('sends a browser to the cabinet instead of a config it cannot use', async () => {
    const answer = await call({ readMergedSubscription: async () => ({ body: 'x', headers: {} }) }, `/sub/m/${TOKEN}`, {
      accept: 'text/html,application/xhtml+xml',
    });
    expect(answer.status).toBe(302);
    expect(answer.headers.get('location')).toBe('/');
  });

  it('is a 404 for a malformed token, or one the panel does not know', async () => {
    expect((await call({ readMergedSubscription: async () => ({ body: '', headers: {} }) }, '/sub/m/short')).status).toBe(404);
    const unknown: MergedSubscriptionReader = {
      readMergedSubscription: async () => {
        throw new UpstreamError('GET', '/api/internal/subscriptions/merged/x', 404, '{"message":"Unknown subscription link"}');
      },
    };
    expect((await call(unknown, `/sub/m/${TOKEN}`)).status).toBe(404);
  });
});
