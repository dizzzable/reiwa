import express from 'express';
import { describe, expect, it, vi } from 'vitest';
import { createProfileRouter } from '../../src/api/routes/profile.js';
import { placementReader } from '../../src/api/lib/profile-notices.js';
import { sendSocketless } from './socketless-request.js';

const id = '6038386d-d05e-4d86-b66d-f6107ac6269c';
const path = 'assets/cards/cover.png';
const sha256 = 'c'.repeat(64);
const image = { mime: 'image/png', base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=' };
function fixture(user = false, enabled = true) {
  const app = express();
  const getExtensionAsset = vi.fn(async (_v: unknown, _i?: unknown): Promise<unknown> => image);
  if (user) app.use((req, _res, next) => {
    req.webSession = { userId: 'owner', createdAt: Date.now(), lastActivity: Date.now(), ip: '127.0.0.1' };
    next();
  });
  app.use(createProfileRouter({
    adminClient: { user: { getExtensionAsset } } as never, sessionStore: null, config: {} as never,
    webSessionStore: { getRedis: () => ({ get: async () => JSON.stringify({
      kind: 'declared', version: '0.9.7.93', capabilities: enabled ? ['panel.extension-placements'] : [], at: Date.now(),
    }) }) } as never,
  }));
  function read(guest: boolean, extra: Record<string, string> = {}) {
    const query = new URLSearchParams({ revision: '4', path,
      ...(guest ? { slot: 'cabinet.login', sha256 } : { slot: 'cabinet.tabs', id }), ...extra });
    return sendSocketless(app, { method: 'GET', url: (guest ? '/extension-entry-assets?' : '/me/extension-assets?') + query });
  }
  return { read, getExtensionAsset };
}

describe('scoped SDK 3.3 files', () => {
  it('sends the current identity only to a member resource and never caches grants', async () => {
    const { read, getExtensionAsset } = fixture(true);
    const response = await read(false);
    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toContain('no-store');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['content-type']).toBe('image/png');
    expect(getExtensionAsset).toHaveBeenCalledWith({ id, revision: 4, slot: 'cabinet.tabs', path }, { userId: 'owner' });
    getExtensionAsset.mockRejectedValueOnce(new Error('revoked'));
    expect((await read(false)).status).toBe(404);
    expect((await read(true)).status).toBe(200);
    expect(getExtensionAsset).toHaveBeenLastCalledWith({ sha256, revision: 4, slot: 'cabinet.login', path }, undefined);
  });

  it('rejects forged identities, private paths, fonts in auth and unknown panels', async () => {
    const { read, getExtensionAsset } = fixture();
    expect((await read(false)).status).toBe(401);
    const invalid: Record<string, string>[] = [{ id }, { userId: 'other' }, { slot: 'cabinet.tabs' }, { slot: 'admin.dashboard' },
      { path: 'assets/font.woff2' }, { path: 'assets/../file.png' }, { path: 'https://other.invalid/img.png' },
      { path: 'assets/icon.svg' }, { revision: '1e3' }, { sha256: 'wrong' }];
    for (const extra of invalid) {
      expect((await read(true, extra)).status).toBe(404);
    }
    expect(getExtensionAsset).not.toHaveBeenCalled();
    const old = fixture(true, false);
    expect((await old.read(true)).status).toBe(404);
    expect(old.getExtensionAsset).not.toHaveBeenCalled();
  });

  it('rejects mismatched media and non-canonical base64', async () => {
    const { read, getExtensionAsset } = fixture(true);
    for (const raw of [{ ...image, mime: 'text/html' }, { ...image, base64: 'PGh0bWw+' },
      { ...image, base64: image.base64 + '!' }, { ...image, key: 'secret' }]) {
      getExtensionAsset.mockResolvedValueOnce(raw);
      expect((await read(false)).status).toBe(404);
    }
  });

  it('does not send an installation identifier or an unscoped banner to a guest', async () => {
    const title = { ru: 'Вход', en: 'Login' };
    const auth = { layout: 'form-first', collapse: false, order: [], buttons: 'rows' };
    const skin = { bannerAsset: path, accent: '#ffeecc', gradient: '#aa11cc', font: 'rounded', radius: 12, duration: 200, easing: 'ease' };
    const card = { title, message: title, auth, skin };
    expect(await placementReader(async () => [{ id, ...card }], true)()).toEqual([]);
    expect(await placementReader(async () => [{ id, revision: 2, sha256, ...card }], true)()).toEqual([{ revision: 2, sha256, ...card }]);
  });
});
