/**
 * The editable profile name is gone, and the cabinet shows the name read-only.
 *
 * The owner decided the subscriber's name stays Telegram-set: the panel writes
 * it from the Telegram profile (or the login) when the row is created, and the
 * cabinet displayed it read-only everywhere before a short-lived wave added an
 * «Изменить имя» dialog, `PATCH /api/v1/me/profile`, and the panel route behind
 * it (`internal-user-edge.service.ts` → `PATCH /internal/user/name`, deleted
 * with its DTO). An old cabinet that still calls the BFF route now gets a 404
 * instead of a panel write.
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFileSync } from 'node:fs';

import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';

import { createProfileRouter } from '../../src/api/routes/profile.js';
import { loadConfig } from '../../src/core/config/index.js';
import { AdminClient } from '../../src/infrastructure/admin-client/admin-client.js';
import { sendSocketless } from './socketless-request.js';

const servers: http.Server[] = [];
const clients: AdminClient[] = [];

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((done) => server.close(() => done()))));
});

describe('the editable profile name', () => {
  it('answers 404, and nothing reaches the panel', async () => {
    const calls: string[] = [];
    const panel = http.createServer((req, res) => {
      req.resume();
      req.on('end', () => {
        calls.push(`${req.method ?? ''} ${req.url ?? ''}`);
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ statusCode: 500, message: 'should not be reached' }));
      });
    });
    await new Promise<void>((ready) => panel.listen(0, '127.0.0.1', ready));
    servers.push(panel);
    const adminClient = new AdminClient(`http://127.0.0.1:${(panel.address() as AddressInfo).port}`, 'internal-token');
    clients.push(adminClient);
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.webSession = { userId: 'user-a', createdAt: Date.now(), ip: '127.0.0.1', lastActivity: Date.now() };
      req.webSessionId = 'session-a';
      next();
    });
    app.use('/api/v1', createProfileRouter({ adminClient, sessionStore: null, config: loadConfig({ NODE_ENV: 'test' }) }));

    const response = await sendSocketless(app, {
      method: 'PATCH',
      url: '/api/v1/me/profile',
      body: { name: 'Ann' },
    });

    expect(response.status).toBe(404);
    expect(calls, 'the removed route still relays to the panel').toEqual([]);
  });

  it('leaves no admin-client method, no API-client call, and no field in the settings screen', () => {
    const adminClient = new AdminClient('http://127.0.0.1:9', 'internal-token');
    expect('updateName' in adminClient.user).toBe(false);
    void adminClient.close();

    const settings = readFileSync(
      new URL('../../web/src/features/settings/settings-page.tsx', import.meta.url),
      'utf8',
    );
    const profile = readFileSync(
      new URL('../../web/src/lib/api-client/profile.ts', import.meta.url),
      'utf8',
    );

    expect(settings).not.toContain('editName');
    expect(settings).not.toContain('settings-name');
    expect(settings).not.toContain('updateProfile');
    expect(profile).not.toContain('updateProfile');
    expect(profile).not.toContain('/me/profile');
  });
});
