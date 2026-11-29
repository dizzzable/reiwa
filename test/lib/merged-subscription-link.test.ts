/**
 * A SUBSCRIPTION OF TWO PARTS GOES OUT WITH ONE LINK — THE CABINET'S.
 *
 * The panel sends the first Remnawave profile's own link as `url` / `configUrl`
 * and, once the second profile is linked, `mergedLinkToken` beside them. The
 * rewrite puts `<cabinet>/sub/m/<token>` in their place, so nothing downstream
 * can hand a customer half of what they bought. What it must never do is break
 * a list that worked: no public address, a malformed token, a subscription with
 * no link yet and a shape it does not know all leave the panel's own values.
 */
import { describe, expect, it, vi } from 'vitest';

import type { ReiwaConfig } from '../../src/config.js';
import { createMergedSubscriptionHandler } from '../../src/api/routes/merged-subscription.js';
import {
  buildMergedSubscriptionUrl,
  createMergedLinkRewriter,
  isMergedLinkToken,
  resolveMergedLinkBase,
} from '../../src/lib/merged-subscription-link.js';

const BASE = 'https://cabinet.example.test';
/** 24 random bytes in base64url, as the panel mints one. */
const TOKEN = 'Zk3_q-7XbT0aYw9LmN2pQr5sUv8xC1dE';
const FIRST = 'https://sub.example.test/s/AbC123';

const config = (fields: Record<string, unknown>): ReiwaConfig => fields as unknown as ReiwaConfig;

function row(fields: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'cmsub0001abcdefghijklmno',
    userRemnaId: '7d6f0c0e-2f0b-4a55-9a1e-0b6f0c7a9d11',
    profileName: 'rz_login_sub',
    url: FIRST,
    configUrl: FIRST,
    ...fields,
  };
}

describe('the address a merged link is built on', () => {
  it('is the configured public address, with the scheme the cabinet infers for it', () => {
    expect(resolveMergedLinkBase(config({ REIWA_DOMAIN: 'cabinet.example.test' }))).toBe(BASE);
    expect(resolveMergedLinkBase(config({ REIWA_DOMAIN: 'https://cabinet.example.test/' }))).toBe(BASE);
    expect(resolveMergedLinkBase(config({ REIWA_DOMAIN: 'localhost:5000' }))).toBe('http://localhost:5000');
    // The deprecated name still answers for an installation that has only it.
    expect(resolveMergedLinkBase(config({ REIWA_PUBLIC_WEB_URL: 'cabinet.example.test' }))).toBe(BASE);
  });

  it('is nothing when no address is configured, or it could not be one', () => {
    expect(resolveMergedLinkBase(config({}))).toBeNull();
    expect(resolveMergedLinkBase(config({ REIWA_DOMAIN: '   ' }))).toBeNull();
    expect(resolveMergedLinkBase(config({ REIWA_DOMAIN: 'https://user:secret@cabinet.example.test' }))).toBeNull();
    expect(resolveMergedLinkBase(config({ REIWA_DOMAIN: 'https://cabinet.example.test/?next=1' }))).toBeNull();
    expect(resolveMergedLinkBase(config({ REIWA_DOMAIN: 'cabinet example.test' }))).toBeNull();
  });
});

describe('the merged link itself', () => {
  it('is <base>/sub/m/<token>', () => {
    expect(buildMergedSubscriptionUrl(BASE, TOKEN)).toBe(`${BASE}/sub/m/${TOKEN}`);
    expect(buildMergedSubscriptionUrl(`${BASE}/`, TOKEN)).toBe(`${BASE}/sub/m/${TOKEN}`);
  });

  it.each([
    ['too short', 'short'],
    ['too long', 'a'.repeat(65)],
    ['a path', '../../api/v1/health'],
    ['a query', `${TOKEN.slice(0, 20)}?x=1`],
    ['a slash', `${TOKEN.slice(0, 16)}/${TOKEN.slice(16)}`],
    ['not a string', 1234567890123456],
    ['nothing', null],
  ])('is never built around %s', (_name, token) => {
    expect(isMergedLinkToken(token)).toBe(false);
    expect(buildMergedSubscriptionUrl(BASE, token)).toBeNull();
  });

  it('is not built without an address', () => {
    expect(buildMergedSubscriptionUrl(null, TOKEN)).toBeNull();
  });

  it("is one the cabinet's own route serves: the two token rules agree", async () => {
    // The route keeps its own copy of the rule. A token this file puts into a
    // link and that file refuses would be a link that answers 404 to every app.
    for (const token of ['a'.repeat(16), 'Z'.repeat(64), TOKEN]) {
      const asked: string[] = [];
      const handler = createMergedSubscriptionHandler({
        readMergedSubscription: async (given) => {
          asked.push(given);
          return { body: 'ok', headers: {} };
        },
      });
      const path = new URL(buildMergedSubscriptionUrl(BASE, token) ?? '').pathname;
      const response = { statusCode: 0, setHeader: vi.fn(), status: vi.fn(), send: vi.fn(), end: vi.fn() };
      response.status.mockImplementation((code: number) => {
        response.statusCode = code;
        return response;
      });
      const request = {
        method: 'GET',
        params: { token: path.slice('/sub/m/'.length) },
        headers: { 'user-agent': 'Happ/3.1' },
        get: (name: string) => (name.toLowerCase() === 'user-agent' ? 'Happ/3.1' : undefined),
      };
      await (handler as unknown as (req: unknown, res: unknown, next: () => void) => Promise<void>)(
        request,
        response,
        () => undefined,
      );
      expect(response.statusCode).toBe(200);
      expect(asked).toEqual([token]);
    }
  });
});

describe('a subscription of two parts, as the SPA receives it', () => {
  it("carries the merged link in place of the first profile's, and keeps the token", () => {
    const merged = `${BASE}/sub/m/${TOKEN}`;
    const out = createMergedLinkRewriter(BASE).one(row({ mergedLinkToken: TOKEN, trafficLimit: 100 }));
    expect(out).toEqual({ ...row({ trafficLimit: 100 }), url: merged, configUrl: merged, mergedLinkToken: TOKEN });
  });

  it('leaves everything the panel addresses the subscription by exactly as it came', () => {
    const out = createMergedLinkRewriter(BASE).one(row({ mergedLinkToken: TOKEN })) as Record<string, unknown>;
    expect(out['id']).toBe('cmsub0001abcdefghijklmno');
    expect(out['userRemnaId']).toBe('7d6f0c0e-2f0b-4a55-9a1e-0b6f0c7a9d11');
    expect(out['profileName']).toBe('rz_login_sub');
  });

  it('does not invent a `configUrl` on a row that has none', () => {
    const bare = row({ mergedLinkToken: TOKEN });
    delete bare['configUrl'];
    const out = createMergedLinkRewriter(BASE).one(bare) as Record<string, unknown>;
    expect(out['url']).toBe(`${BASE}/sub/m/${TOKEN}`);
    expect('configUrl' in out).toBe(false);
  });

  it('rewrites each row of a list on its own, and nothing else in the answer', () => {
    const payload = {
      total: 3,
      subscriptions: [
        row({ id: 'a', mergedLinkToken: TOKEN }),
        row({ id: 'b' }),
        row({ id: 'c', url: null, configUrl: null }),
      ],
    };
    const out = createMergedLinkRewriter(BASE).list(payload) as {
      total: number;
      subscriptions: Array<Record<string, unknown>>;
    };
    expect(out.total).toBe(3);
    expect(out.subscriptions[0]?.['url']).toBe(`${BASE}/sub/m/${TOKEN}`);
    // A subscription of one part is the very object the panel sent.
    expect(out.subscriptions[1]).toBe(payload.subscriptions[1]);
    expect(out.subscriptions[2]).toBe(payload.subscriptions[2]);
  });
});

describe('what the rewrite never breaks', () => {
  it("no public address: the first profile's link stays, the token goes, and the caller is told", () => {
    const told = vi.fn();
    const out = createMergedLinkRewriter(null).one(row({ mergedLinkToken: TOKEN }), told);
    expect(out).toEqual(row());
    expect(told).toHaveBeenCalledTimes(1);
  });

  it('a malformed token is ignored: the link stays and the token does not reach the browser', () => {
    const told = vi.fn();
    for (const token of ['short', '../../etc/passwd', 42, null, '']) {
      expect(createMergedLinkRewriter(BASE).one(row({ mergedLinkToken: token }), told)).toEqual(row());
      // Nor is it the missing address's doing, so nothing is said about one.
      expect(createMergedLinkRewriter(null).one(row({ mergedLinkToken: token }), told)).toEqual(row());
    }
    expect(told).not.toHaveBeenCalled();
  });

  it('a subscription with no link yet stays one: it is still being set up', () => {
    for (const url of [null, '']) {
      const out = createMergedLinkRewriter(BASE).one(row({ url, configUrl: url, mergedLinkToken: TOKEN }));
      expect(out).toEqual(row({ url, configUrl: url }));
    }
  });

  it('a shape it does not know passes through untouched', () => {
    const rewriter = createMergedLinkRewriter(BASE);
    for (const value of [null, undefined, 'text', 7, [row({ mergedLinkToken: TOKEN })]]) {
      expect(rewriter.one(value)).toBe(value);
      expect(rewriter.list(value)).toBe(value);
    }
    const noList = { subscriptions: 'nope' };
    expect(rewriter.list(noList)).toBe(noList);
    // A row that is not an object stays where it was in the list.
    expect(rewriter.list({ subscriptions: [null, 'x'] })).toEqual({ subscriptions: [null, 'x'] });
  });
});
