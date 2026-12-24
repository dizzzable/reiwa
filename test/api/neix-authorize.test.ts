import type { AddressInfo } from 'node:net';
import { once } from 'node:events';
import express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createNeixAuthorizeRouter } from '../../src/api/routes/neix-authorize.js';
import { createCsrfProtection } from '../../src/api/middleware/csrf-protection.js';

const attemptId = 'demo_attempt_00000000000001B';
const issuer = 'https://api.neix.example';
const cabinetOrigin = 'https://cabinet.provider.example';
const path = '/connect/authorize?attemptId=' + attemptId;
const callback = 'http://127.0.0.1:49100/connect/return?code=demo_callback_native_0000001&state=demo_state_00000000000000001&issuer=' + encodeURIComponent(issuer);
const view = {
  status: 'pending', comparisonCode: '041285', installationLabel: '<script>bad</script>',
  expiresAt: '2027-01-08T10:05:00Z',
  subscriptions: [{ id: 'a', name: 'A', expiresAt: null }, { id: 'b', name: '<img src=x>', expiresAt: null }],
};
let stop: (() => void) | undefined;
afterEach(() => { stop?.(); });

async function setup() {
  const app = express();
  const link = vi.fn(async (_input: unknown): Promise<unknown> => view);
  const sessionsState = vi.fn(async (): Promise<{ sessionsRevokedAt: string | null }> => ({ sessionsRevokedAt: null }));
  const state = { session: 'session-one' };
  app.use((req, _res, next) => {
    if (state.session) {
      req.webSession = { userId: 'owner', ip: '127.0.0.1', createdAt: 100, lastActivity: 100 };
      req.webSessionId = state.session;
    }
    next();
  });
  app.use('/api', createCsrfProtection({ allowedOrigin: cabinetOrigin }));
  app.use(createNeixAuthorizeRouter({ user: { neixConnectAttempt: link }, webAuth: { sessionsState } }, {
    issuer, cabinetOrigin, loopbackPath: '/connect/return', httpsRedirects: [],
  }));
  const server = app.listen(0, '127.0.0.1');
  stop = () => { server.close(); server.closeAllConnections(); };
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  const get = (lang = 'ru', url = path) => fetch(base + url, { headers: { 'accept-language': lang } });
  const post = (body: URLSearchParams, origin = cabinetOrigin) => fetch(base + '/api/v1/neix-connect/confirm', {
    method: 'POST', redirect: 'manual', headers: origin ? { origin } : {}, body,
  });
  const form = async () => {
    const html = await (await get()).text();
    const csrf = html.match(/name="csrf" value="([a-f0-9]{64})"/)?.[1];
    if (!csrf) throw new Error('Missing csrf');
    return new URLSearchParams({ attemptId, comparisonCode: '041285', subscriptionIds: 'a', approved: 'yes', csrf });
  };
  return { link, sessionsState, state, get, post, form };
}

describe('native authorization in the system browser', () => {
  it('only a current web session can see the form, refuses a failed session check', async () => {
    const { state, get, sessionsState, link } = await setup();
    state.session = '';
    expect((await get()).status).toBe(401);
    state.session = 'current';
    sessionsState.mockRejectedValueOnce(new Error('offline'));
    expect((await get()).status).toBe(503);
    sessionsState.mockResolvedValueOnce({ sessionsRevokedAt: new Date(500).toISOString() });
    expect((await get()).status).toBe(401);
    expect((await get('en', path + '&comparisonCode=041285')).status).toBe(400);
    expect(link).not.toHaveBeenCalled();
  });

  it('shows the leading zero, escapes untrusted names, and never preselects a subscription', async () => {
    const { get, link } = await setup();
    const response = await get();
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(response.headers.get('referrer-policy')).toBe('origin');
    expect(response.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    const html = await response.text();
    expect(html).toContain('Сравните код');
    expect(html).toContain('041285');
    expect(html).not.toMatch(/<img|<script| checked|session-one/);
    expect(html).toContain('&lt;script&gt;');
    expect(await (await get('en')).text()).toContain('Compare this code');
    expect(link).toHaveBeenCalledWith({ action: 'inspect', attemptId, userId: 'owner', sessionRef: expect.stringMatching(/^[a-f0-9]{64}$/) });
  });

  it('rejects origin, changed code, missing consent, account injection and another browser session', async () => {
    const { post, form, state, link } = await setup();
    const body = await form();
    expect((await post(body, 'https://other.example')).status).toBe(403);
    expect((await post(body, '')).status).toBe(403);
    const empty = new URLSearchParams(body);
    empty.delete('subscriptionIds');
    expect((await post(empty)).status).toBe(400);
    for (const [field, value] of [['comparisonCode', '000000'], ['approved', 'no'], ['userId', 'other'], ['attemptId', attemptId + '2']]) {
      const bad = new URLSearchParams(body);
      bad.set(field, value);
      expect([400, 403]).toContain((await post(bad)).status);
    }
    state.session = 'other-session';
    expect((await post(body)).status).toBe(403);
    expect(link).toHaveBeenCalledTimes(1);
  });

  it('forwards exactly the selected subscriptions and redirects without returning a callback body', async () => {
    const { post, form, link } = await setup();
    const body = await form();
    body.append('subscriptionIds', 'b');
    link.mockResolvedValueOnce({ status: 'redirect', location: callback });
    const result = await post(body);
    expect(result.status).toBe(303);
    expect(result.headers.get('referrer-policy')).toBe('no-referrer');
    expect(result.headers.get('location')).toBe(callback);
    expect(await result.text()).toBe('');
    expect(link).toHaveBeenLastCalledWith({
      action: 'confirm', attemptId, userId: 'owner', sessionRef: expect.any(String),
      approved: true, comparisonCode: '041285', subscriptionIds: ['a', 'b'],
    });
  });

  it('rechecks session on submit and refuses a different callback or issuer', async () => {
    const { post, form, sessionsState, link } = await setup();
    const body = await form();
    sessionsState.mockResolvedValueOnce({ sessionsRevokedAt: new Date(500).toISOString() });
    expect((await post(body)).status).toBe(401);
    expect(link).toHaveBeenCalledTimes(1);
    for (const location of [callback.replace('127.0.0.1', 'other.example'), callback.replace('api.neix', 'other'), callback + '&code=extra']) {
      link.mockResolvedValueOnce({ status: 'redirect', location });
      const result = await post(body);
      expect(result.status).toBe(502);
      expect(result.headers.has('location')).toBe(false);
      expect(await result.text()).not.toContain('demo_callback');
    }
  });

  it('reloading after missed activation only reads status, no code, redirect or login cookie', async () => {
    const { link, get } = await setup();
    for (const [status, message] of [['confirmed', 'Waiting'], ['active', 'Device linked'], ['revoked', 'Device unlinked']]) {
      link.mockResolvedValueOnce({ status });
      const result = await get('en');
      const html = await result.text();
      expect(html).toContain(message);
      expect(html).not.toMatch(/041285|<form/);
      expect(result.headers.has('set-cookie')).toBe(false);
      expect(link).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'inspect' }));
    }
  });
});
