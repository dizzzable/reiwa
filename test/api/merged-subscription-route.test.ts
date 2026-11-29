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

describe('the headers of the merged subscription on the cabinet', () => {
  const answers = (answer: unknown): MergedSubscriptionReader => ({
    readMergedSubscription: async () => answer as never,
  });

  // The types Remnawave gives each format (remnawave/backend `config-types.ts`),
  // as the panel relays them, and a second-part name in each body.
  it.each([
    ['a list of links', 'text/plain; charset=utf-8', 'dmxlc3M6Ly91QGg6NDQzI05M'],
    ['a list typed without a charset', 'text/plain', 'dmxlc3M6Ly91QGg6NDQzI05M'],
    ['a Clash config', 'text/yaml; charset=utf-8', 'proxies:\n  - name: Обход · Москва\n    type: trojan\n'],
    ['a sing-box config', 'application/json; charset=utf-8', '{"outbounds":[{"tag":"Обход · Москва","type":"trojan"}]}'],
    ['an Xray JSON subscription', 'application/json; charset=utf-8', '[{"remarks":"Обход · Москва","outbounds":[]}]'],
  ])('serves %s under the type the panel gave it, byte for byte', async (_format, type, body) => {
    const answer = await call(answers({ body, headers: { 'Content-Type': type } }), `/sub/m/${TOKEN}`);
    expect(answer.status).toBe(200);
    expect(answer.headers.get('content-type')).toBe(type.includes('charset') ? type : `${type}; charset=utf-8`);
    expect(answer.body).toBe(body);
    expect(answer.headers.get('cache-control')).toBe('no-store');
  });

  it('sets the headers an app reads a subscription by, and no other the panel might send', async () => {
    const read = {
      'content-disposition': 'attachment; filename=user',
      'subscription-userinfo': 'upload=0; download=1; total=2; expire=0',
      'profile-title': 'base64:VW5saW1pdGVk',
      'profile-update-interval': '12',
      'profile-web-page-url': 'https://cabinet.example.com',
      'support-url': 'https://t.me/support',
      announce: 'base64:0J/RgNC40LLQtdGC',
      routing: 'happ://routing/add/eyJOYW1lIjoiUlUifQ',
      'x-hwid-active': 'true',
      'x-hwid-not-supported': 'true',
      'x-hwid-max-devices-reached': 'true',
      'x-hwid-limit': 'true',
    };
    const answer = await call(
      answers({
        body: 'bWVyZ2Vk',
        headers: {
          'content-type': 'text/plain; charset=utf-8',
          ...read,
          // The framing of somebody else's answer, and what must never be set
          // from outside on the origin the cabinet's own session lives on.
          'content-length': '3',
          'content-encoding': 'gzip',
          'transfer-encoding': 'chunked',
          'set-cookie': 'reiwa.sid=planted; Path=/',
          location: 'https://elsewhere.example.com/',
          'access-control-allow-origin': '*',
          'content-security-policy': "default-src *",
          etag: 'W/"planted"',
          'x-subscription-extra': 'anything',
        },
      }),
      `/sub/m/${TOKEN}`,
    );
    expect(answer.status).toBe(200);
    expect(answer.body).toBe('bWVyZ2Vk');
    for (const [name, value] of Object.entries(read)) expect(answer.headers.get(name), name).toBe(value);
    expect(answer.headers.get('content-length')).toBe('8');
    for (const name of ['content-encoding', 'transfer-encoding', 'location', 'access-control-allow-origin', 'content-security-policy', 'x-subscription-extra']) {
      expect(answer.headers.get(name), name).toBeNull();
    }
    expect(answer.headers.getSetCookie()).toEqual([]);
    expect(answer.headers.get('etag')).not.toBe('W/"planted"');
  });

  it('never serves the body as a page: no type, or a type no subscription has, goes out as plain text', async () => {
    const page = '<!doctype html><html><body><script>document.title = 1</script></body></html>';
    for (const headers of [{}, { 'content-type': 'text/html; charset=utf-8' }, { 'content-type': 'application/xhtml+xml' }, { 'content-type': 'image/svg+xml' }, { 'content-type': 42 }]) {
      const answer = await call(answers({ body: page, headers }), `/sub/m/${TOKEN}`);
      expect(answer.status).toBe(200);
      expect(answer.headers.get('content-type'), JSON.stringify(headers)).toBe('text/plain; charset=utf-8');
      expect(answer.headers.get('x-content-type-options')).toBe('nosniff');
      expect(answer.body).toBe(page);
    }
  });

  it('leaves out a header whose value cannot be sent, instead of failing the link over it', async () => {
    const answer = await call(
      answers({
        body: 'bWVyZ2Vk',
        headers: {
          'content-type': 'text/plain',
          'profile-title': 'Безлимит',
          announce: 'line\r\nset-cookie: reiwa.sid=planted',
          'support-url': null,
          routing: 42,
          'subscription-userinfo': 'upload=0; download=1; total=2; expire=0',
        },
      }),
      `/sub/m/${TOKEN}`,
    );
    expect(answer.status).toBe(200);
    expect(answer.body).toBe('bWVyZ2Vk');
    expect(answer.headers.get('subscription-userinfo')).toBe('upload=0; download=1; total=2; expire=0');
    for (const name of ['profile-title', 'announce', 'support-url', 'routing']) expect(answer.headers.get(name), name).toBeNull();
    expect(answer.headers.getSetCookie()).toEqual([]);
  });

  it('is a 502 when the panel answers something that is not a subscription', async () => {
    for (const answer of [null, {}, { headers: {} }, { body: { servers: [] }, headers: {} }, { body: 'bWVyZ2Vk', headers: 'none' }]) {
      const response = await call(answers(answer), `/sub/m/${TOKEN}`);
      expect(response.status, JSON.stringify(answer)).toBe(502);
      expect(response.body).toBe('');
    }
  });
});
