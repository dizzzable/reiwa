import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { expect, it } from 'vitest';
import { createNeixWebhookRouter } from '../../src/api/routes/neix-webhook.js';

it('relays only raw Connect bytes and signature headers to the configured endpoint, never follows or retries', async () => {
  const calls: Request[] = [];
  const app = express();
  let status = 204;
  const panel = 'https://panel.example.test';
  app.use(createNeixWebhookRouter(panel, async (url, init) => {
    calls.push(new Request(url, init));
    return new Response(null, { status });
  }));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const target = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/connect/v1/webhook';
    const headers = { 'content-type': 'application/json', 'webhook-id': 'test_1', 'webhook-timestamp': '123',
      'webhook-signature': 'v1,fixture', cookie: 'private=fixture', authorization: 'Bearer fixture' };
    const body = '{\n "name": "Проверка" }\n';
    const post = (suffix = '', signature = 'v1,fixture') => fetch(target + suffix,
      { method: 'POST', headers: { ...headers, 'webhook-signature': signature }, body });
    expect((await post('?target=x')).status).toBe(400);
    expect((await post('', '')).status).toBe(400);
    expect(calls).toHaveLength(0);
    const ok = await post();
    expect(ok.status).toBe(204);
    expect(ok.headers.get('cache-control')).toBe('no-store');
    const req = calls[0]!;
    expect(req.url).toBe(panel + '/api/neix-connect/webhook');
    expect(req.redirect).toBe('error');
    expect(req.headers.has('cookie')).toBe(false);
    expect(req.headers.has('authorization')).toBe(false);
    expect(req.headers.get('webhook-signature')).toBe('v1,fixture');
    expect(await req.text()).toBe(body);
    status = 401;
    expect((await post()).status).toBe(401);
    status = 302;
    expect((await post()).status).toBe(503);
    expect(calls).toHaveLength(3);
  } finally {
    server.close();
    server.closeAllConnections();
  }
});
