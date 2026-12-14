import express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createProfileRouter } from '../../src/api/routes/profile.js';
import { profileNoticeReader } from '../../src/api/lib/profile-notices.js';
import { sendSocketless } from './socketless-request.js';

const card = {
  id: '39efe288-bf79-4a3c-b66c-48def01298af',
  component: 'notice',
  title: { ru: 'Поддержка', en: 'Support' },
  tone: 'info',
  message: { ru: 'Ежедневно', en: 'Every day' },
};

function fixture(signedIn = true, capabilities = ['panel.extension-cards']) {
  const getProfileNotices = vi.fn<() => Promise<unknown>>().mockResolvedValue([card]);
  const app = express();
  if (signedIn) app.use((req, _res, next) => {
    req.webSession = { userId: 'user-a', createdAt: Date.now(), lastActivity: Date.now(), ip: '127.0.0.1' };
    next();
  });
  app.use(createProfileRouter({
    adminClient: { user: { getProfileNotices } } as never,
    sessionStore: null,
    config: { NODE_ENV: 'test' } as never,
    webSessionStore: { getRedis: () => ({
      get: async () => JSON.stringify({ kind: 'declared', version: '0.9.7.86', capabilities, at: Date.now() }),
    }) } as never,
  }));
  return {
    getProfileNotices,
    read: () => sendSocketless(app, { method: 'GET', url: '/me/extension-cards' }),
  };
}

describe('subscriber notice projection', () => {
  afterEach(() => vi.useRealTimers());

  it('requires a session and does not ask legacy panels for cards', async () => {
    const guest = fixture(false);
    expect((await guest.read()).status).toBe(401);
    expect(guest.getProfileNotices).not.toHaveBeenCalled();
    const old = fixture(true, ['panel.login-recovery']);
    expect((await old.read()).body).toEqual([]);
    expect(old.getProfileNotices).not.toHaveBeenCalled();
  });

  it('does not pass subscriber information upstream, expose metadata, or replay a revoked notice', async () => {
    const { read, getProfileNotices } = fixture();
    getProfileNotices.mockResolvedValueOnce([
      { ...card, grants: ['private'], title: { ...card.title, extra: 'private' } },
      { ...card, component: 'html' },
      { ...card, message: { ...card.message, en: 'x'.repeat(401) } },
    ]).mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('internal details'));
    const result = await read();
    expect(result.headers['cache-control']).toBe('no-store');
    expect(result.body).toEqual([card]);
    expect(getProfileNotices).toHaveBeenCalledWith();
    expect((await read()).body).toEqual([]);
    expect((await read()).body).toEqual([]);
    getProfileNotices.mockResolvedValueOnce(Array(5).fill(card));
    expect((await read()).body).toEqual([]);
  });

  it('projects only valid display blocks and keeps unrelated cards available', async () => {
    const { read, getProfileNotices } = fixture();
    const label = card.title;
    const blocks = [
      { type: 'metric', label, value: card.message },
      { type: 'progress', label, percent: 100 },
      { type: 'list', items: [card.message] },
      { type: 'details', label, body: card.message },
    ];
    const invalid = { ...card, id: 'aaaae288-bf79-4a3c-b66c-48def01298af' };
    getProfileNotices.mockResolvedValueOnce([
      { ...card, blocks, metadata: 'private' },
      { ...invalid, blocks: [{ ...blocks[1], percent: 101 }] },
      { ...invalid, blocks: [{ ...blocks[3], url: 'external' }] },
      { ...invalid, blocks: [{ type: 'list', items: [] }] },
    ]);
    expect((await read()).body).toEqual([{ ...card, blocks }]);
  });

  it('projects a local page and excludes author-supplied links and invalid codes', async () => {
    const { read, getProfileNotices } = fixture();
    const page = { title: card.title, label: card.title, message: card.message, code: 'DEMO_25' };
    getProfileNotices.mockResolvedValueOnce([{ ...card, page, archive: 'hidden' }]);
    expect((await read()).body).toEqual([{ ...card, page }]);
    for (const change of [{ url: 'other' }, { code: 'bad code' }, { image: { png: 'url', alt: card.message } },
      { label: { en: 'One language' } }, { blocks: [{ type: 'script' }] }]) {
      getProfileNotices.mockResolvedValueOnce([{ ...card, page: { ...page, ...change } }]);
      expect((await read()).body).toEqual([]);
    }
  });

  it('bounds waiting for an unavailable panel and coalesces concurrent reads', async () => {
    vi.useFakeTimers();
    const fetch = vi.fn(() => new Promise<unknown>(() => {}));
    const read = profileNoticeReader(fetch);
    const requests = Promise.all([read(), read()]);
    await vi.advanceTimersByTimeAsync(2500);
    expect(await requests).toEqual([[], []]);
    expect(fetch).toHaveBeenCalledTimes(1);
    fetch.mockResolvedValueOnce([card]);
    expect(await read()).toEqual([card]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
