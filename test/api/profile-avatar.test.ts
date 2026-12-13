import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { expect, it, vi } from 'vitest';

import { createProfileRouter } from '../../src/api/routes/profile.js';

it('scopes avatar changes to the current user and never interprets a missing image as deletion', async () => {
  const getAvatar = vi.fn(async () => ({ custom: true }));
  const saveAvatar = vi.fn(async () => ({ custom: false }));
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.webSession = { userId: 'owner', createdAt: Date.now(), lastActivity: Date.now(), ip: '127.0.0.1' };
    next();
  });
  app.use(createProfileRouter({
    adminClient: { user: { getAvatar, saveAvatar } } as never,
    sessionStore: null,
    config: { NODE_ENV: 'test' } as never,
  }));
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/session/avatar?full=1&userId=other`;
    const response = await fetch(url);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(getAvatar).toHaveBeenCalledWith({ userId: 'owner' }, true);
    const update = (body: object) => fetch(url, {
      method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    expect((await update({})).status).toBe(400);
    expect(saveAvatar).not.toHaveBeenCalled();
    expect((await update({ userId: 'other', image: null })).status).toBe(200);
    expect(saveAvatar).toHaveBeenCalledWith({ userId: 'owner' }, null);
  } finally {
    server.close();
  }
});
