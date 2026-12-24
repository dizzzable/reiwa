import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import express from 'express';
import cookieParser from 'cookie-parser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { connectCabinet } from '../../src/api/routes/neix-authorize.js';
import { createNeixSessionRouter } from '../../src/api/routes/neix-session.js';

const origin = 'https://portal.example.test';
const code = 'demo_ticket_000000000000001';
const session = 'a'.repeat(43);
let stop: () => void;
afterEach(() => stop?.());

async function setup() {
  const neixConnectSession = vi.fn(async (_input: unknown): Promise<unknown> => ({ session, expiresIn: 300 }));
  const app = express();
  app.use(cookieParser());
  app.use(createNeixSessionRouter({ neixConnectSession }, origin));
  app.use((_req, res) => res.status(404).end());
  const server = app.listen(0, '127.0.0.1');
  stop = () => { server.close(); server.closeAllConnections(); };
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  const post = (body: BodyInit, query = '', source = origin) => fetch(base + '/connect/v1/session' + query, {
    method: 'POST', body, headers: { origin: source }, redirect: 'manual',
  });
  const get = (cookie: string) => fetch(base + '/connect', { headers: { cookie, 'accept-language': 'en' } });
  const action = (body: URLSearchParams, source = origin) => fetch(base + '/connect/v1/action', {
    method: 'POST', body, headers: { cookie: 'neix_connect_session=' + session, origin: source, 'accept-language': 'en' },
  });
  return { neixConnectSession, post, get, action };
}

describe('openCabinet', () => {
  it('requires explicit opt-in, HTTPS and a configured internal signature', async () => {
    await setup();
    const settings = { NEIX_CONNECT_ISSUER: 'https://api.example.test', NEIX_CONNECT_REDIRECTS: null,
      REZEIS_INTERNAL_SHARED_SECRET: 's'.repeat(32) };
    expect(connectCabinet(settings, origin)).toBeNull();
    const enabled = { ...settings, NEIX_CONNECT_ENABLED: 'true' as const };
    expect(connectCabinet(enabled, origin)?.cabinetOrigin).toBe(origin);
    expect(() => connectCabinet(enabled, 'http://example.test')).toThrow();
    expect(() => connectCabinet({ ...enabled, REZEIS_INTERNAL_SHARED_SECRET: '' }, origin)).toThrow();
  });

  it('validates CSRF, pins the quote, escapes display names and requires explicit disconnection', async () => {
    const { neixConnectSession, get, action } = await setup();
    const extract = (html: string, operation: string) => {
      const match = html.split('<form ').find((piece) => piece.split('</form>')[0]?.includes('value="' + operation + '"'));
      if (!match) throw new Error('form not found');
      const fields = new URLSearchParams();
      for (const [,name,value] of match.split('</form>')[0]!.matchAll(/type="hidden" name="([^"]+)" value="([^"]+)"/g)) {
        fields.set(name!, value!);
      }
      return fields;
    };
    neixConnectSession.mockResolvedValueOnce({ action: 'renew', expiresAt: null, deviceLimit: 2,
      planName: '<script>alert(1)</script>', supportUrl: 'https://support.example.test/',
      renewal: { days: [30], gateways: [{ type: 'PLATEGA', name: 'Test' }] } });
    const html = await (await get('neix_connect_session=' + session)).text();
    expect(html).toContain('Contact support');
    expect(html).not.toContain('<script>');
    const form = extract(html, 'quote');
    form.set('gateway','PLATEGA'); form.set('days','30');
    expect((await action(form, 'https://other.example')).status).toBe(403);
    neixConnectSession.mockResolvedValueOnce({ quote: { gateway: 'PLATEGA', days: 30, planId: 'planA',
      amount: '120', currency: 'RUB', name: 'Test' } });
    const review = await (await action(form)).text();
    expect(review).toContain('120 RUB');
    const checkout = extract(review, 'checkout');
    checkout.set('amount','1');
    expect((await action(checkout)).status).toBe(403);
    checkout.set('amount','120');
    neixConnectSession.mockResolvedValueOnce({ checkoutUrl: 'https://checkout.example.test/pay' });
    expect(await (await action(checkout)).text()).toContain('https://checkout.example.test/pay');
    const revoke = extract(html, 'disconnect');
    expect((await action(revoke)).status).toBe(403);
    revoke.set('approved','yes');
    neixConnectSession.mockResolvedValueOnce({ closed: true });
    const result = await action(revoke);
    expect(result.headers.get('set-cookie')).toContain('neix_connect_session=;');
    expect(neixConnectSession).toHaveBeenLastCalledWith({ session, command: { kind: 'disconnect' } });
  });

  it('only accepts form POST with a single code and no URL parameters or foreign source', async () => {
    const { neixConnectSession, post } = await setup();
    expect((await post(JSON.stringify({ code }))).status).toBe(400);
    expect((await post(new URLSearchParams({ code }), '?x=1')).status).toBe(400);
    expect((await post(new URLSearchParams({ code, userId: 'other' }))).status).toBe(400);
    expect((await post(new URLSearchParams({ code }), '', 'https://other.example')).status).toBe(403);
    expect(neixConnectSession).not.toHaveBeenCalled();
  });

  it('a limited cookie has its own path, cannot fall back to regular auth and rechecks on every landing', async () => {
    const { neixConnectSession, post, get } = await setup();
    expect((await get('reiwa_web_session=normal')).status).toBe(401);
    const res = await post(new URLSearchParams({ code }));
    expect(res.status).toBe(204);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.has('location')).toBe(false);
    const header = res.headers.get('set-cookie')!;
    for (const piece of ['neix_connect_session=', 'HttpOnly', 'Secure', 'Path=/connect', 'SameSite=Strict']) {
      expect(header).toContain(piece);
    }
    expect(header).not.toContain('reiwa_web_session');
    expect(neixConnectSession).toHaveBeenCalledWith({ code });
    neixConnectSession.mockResolvedValueOnce({ action: 'renew', expiresAt: null });
    const first = await get(header.split(';')[0]!);
    expect(await first.text()).toContain('Subscription renewal');
    expect(neixConnectSession).toHaveBeenLastCalledWith({ session });
    neixConnectSession.mockRejectedValueOnce(new Error('offline'));
    const second = await get(header.split(';')[0]!);
    expect(second.status).toBe(503);
    expect(await second.text()).toContain('href="/"');
    expect(second.headers.get('set-cookie')).toContain('neix_connect_session=;');
  });

  it('never sends the ticket onward by redirect or creates a cookie when redemption is uncertain', async () => {
    const { neixConnectSession, post } = await setup();
    neixConnectSession.mockRejectedValueOnce(new Error('lost response'));
    const res = await post(new URLSearchParams({ code }));
    expect(res.status).toBe(503);
    expect(neixConnectSession).toHaveBeenCalledTimes(1);
    expect(res.headers.has('location')).toBe(false);
    expect(res.headers.has('set-cookie')).toBe(false);
  });
});
