import http from 'node:http';
import express from 'express';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { createContentRouter } from '../../src/api/routes/content.js';
import { UpstreamError } from '../../src/core/errors/upstream-error.js';

/**
 * A subscription issued from a plan of two parts has two traffic limits, so a
 * traffic top-up and a traffic reset say which part they are for: `targetPart`
 * in the body of `POST /add-ons/purchase` and of the free
 * `POST /add-ons/subscriptions/:id/reset-traffic`.
 *
 * The cabinet does not trust the browser with it. The two routes send it on
 * only as exactly `primary` or `secondary`; with no such key they ask the panel
 * exactly what they asked before; and anything else is refused here, with the
 * routes' own `{ message }`, before the panel is asked at all. Whether the
 * add-on can be bought for that part is the panel's to say — its two refusals
 * reach the page as their code on both routes.
 *
 * Driven through the real router, as `add-on-purchase-refusal-route.test.ts`.
 */

const INVALID = { message: "targetPart must be 'primary' or 'secondary'" };
const CHECKOUT = { paymentId: 'pay-1', checkoutUrl: 'https://pay/1' };

/** What a browser can put under the key that is neither of the two names. */
const NOT_A_PART: ReadonlyArray<readonly [string, unknown]> = [
  ['another word', 'both'],
  ['an empty string', ''],
  ['a name in another case', 'PRIMARY'],
  ['a name with a space', 'secondary '],
  ['null', null],
  ['a number', 1],
  ['a boolean', true],
  ['a list of names', ['primary']],
  ['an object', { part: 'primary' }],
];

const purchase = vi.fn();
const claimFreeTrafficReset = vi.fn();
const silentLogger = {
  info: () => undefined,
  warn: vi.fn(),
  error: vi.fn(),
  debug: () => undefined,
  child: () => silentLogger,
};

function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  // `requireMode` fails open without a policy: the access gate is not this file's subject.
  app.locals['adminClient'] = null;
  app.use((req, _res, next) => {
    req.webSession = { userId: 'user-cuid-1', createdAt: 0, ip: '127.0.0.1', lastActivity: 0 };
    (req as unknown as { log: typeof silentLogger }).log = silentLogger;
    next();
  });
  app.use(
    '/api/v1',
    createContentRouter({
      adminClient: { addOns: { purchase, claimFreeTrafficReset } } as never,
      sessionStore: null,
      config: {} as never,
    }),
  );
  return app;
}

let server: http.Server;
let port = 0;

beforeAll(async () => {
  server = http.createServer(makeApp());
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as { port: number }).port;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

afterEach(() => {
  purchase.mockReset();
  claimFreeTrafficReset.mockReset();
  silentLogger.warn.mockClear();
  silentLogger.error.mockClear();
});

async function post(path: string, body: Record<string, unknown>): Promise<{ status: number; body: unknown }> {
  const raw = JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: `/api/v1${path}`,
        method: 'POST',
        headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw) },
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => {
          data += chunk;
        });
        res.on('end', () => {
          resolve({ status: res.statusCode ?? 0, body: data.length > 0 ? JSON.parse(data) : null });
        });
      },
    );
    req.on('error', reject);
    req.end(raw);
  });
}

const PURCHASE = { addOnId: 'addon-1', subscriptionId: 'sub-1', gatewayType: 'YOOKASSA', expectedAddOnRevision: 3 };
const postPurchase = (extra: Record<string, unknown> = {}) => post('/add-ons/purchase', { ...PURCHASE, ...extra });
const postReset = (extra: Record<string, unknown> = {}) =>
  post('/add-ons/subscriptions/sub-1/reset-traffic', { addOnId: 'addon-reset', ...extra });

/** A refusal as the panel's `AdminSafeExceptionFilter` writes it when it forwards the code. */
function panelRefusal(path: string, code: string): UpstreamError {
  return new UpstreamError(
    'POST',
    path,
    400,
    JSON.stringify({
      timestamp: '2026-11-29T12:00:00.000Z',
      path,
      requestId: 'req-part-1',
      statusCode: 400,
      message: 'the panel’s own sentence',
      errorCode: code,
      code,
    }),
  );
}

describe('POST /add-ons/purchase — the part of a subscription of two parts', () => {
  it.each(['primary', 'secondary'] as const)('sends %s on to the panel', async (targetPart) => {
    purchase.mockResolvedValueOnce(CHECKOUT);

    const response = await postPurchase({ targetPart });

    expect(response).toEqual({ status: 200, body: CHECKOUT });
    expect(purchase).toHaveBeenCalledTimes(1);
    expect(purchase.mock.calls[0]?.[0]).toMatchObject({
      identity: { userId: 'user-cuid-1' },
      addOnId: 'addon-1',
      subscriptionId: 'sub-1',
      gatewayType: 'YOOKASSA',
      expectedAddOnRevision: 3,
      targetPart,
    });
  });

  it('asks for no part when the request names none — a subscription of one part', async () => {
    purchase.mockResolvedValueOnce(CHECKOUT);

    const response = await postPurchase();

    expect(response.status).toBe(200);
    expect(purchase.mock.calls[0]?.[0]).toMatchObject({ addOnId: 'addon-1', subscriptionId: 'sub-1' });
    expect((purchase.mock.calls[0]?.[0] as { targetPart?: unknown }).targetPart).toBeUndefined();
  });

  it.each(NOT_A_PART)('refuses %s, and never asks the panel', async (_name, targetPart) => {
    const response = await postPurchase({ targetPart });

    expect(response).toEqual({ status: 400, body: INVALID });
    expect(purchase).not.toHaveBeenCalled();
  });

  it('still names what is missing first', async () => {
    const response = await post('/add-ons/purchase', { addOnId: 'addon-1', targetPart: 'both' });

    expect(response).toEqual({
      status: 400,
      body: { message: 'addOnId, subscriptionId and gatewayType are required' },
    });
  });
});

describe('POST /add-ons/subscriptions/:id/reset-traffic — the part whose traffic is reset', () => {
  it.each(['primary', 'secondary'] as const)('sends %s on to the panel, beside the owner', async (targetPart) => {
    claimFreeTrafficReset.mockResolvedValueOnce({ ok: true, reason: null });

    const response = await postReset({ targetPart });

    expect(response).toEqual({ status: 200, body: { ok: true, reason: null } });
    expect(claimFreeTrafficReset).toHaveBeenCalledTimes(1);
    expect(claimFreeTrafficReset).toHaveBeenCalledWith(
      'sub-1',
      'addon-reset',
      expect.objectContaining({ userId: 'user-cuid-1' }),
      targetPart,
    );
  });

  it('asks for no part when the request names none', async () => {
    claimFreeTrafficReset.mockResolvedValueOnce({ ok: false, reason: 'the free allowance for this term is used up' });

    const response = await postReset();

    // The panel's ordinary «no» still travels as it did.
    expect(response).toEqual({
      status: 200,
      body: { ok: false, reason: 'the free allowance for this term is used up' },
    });
    expect(claimFreeTrafficReset.mock.calls[0]).toHaveLength(4);
    expect(claimFreeTrafficReset.mock.calls[0]?.[3]).toBeUndefined();
  });

  it.each(NOT_A_PART)('refuses %s, and never asks the panel', async (_name, targetPart) => {
    const response = await postReset({ targetPart });

    expect(response).toEqual({ status: 400, body: INVALID });
    expect(claimFreeTrafficReset).not.toHaveBeenCalled();
  });

  it('still asks for the add-on first', async () => {
    expect(await post('/add-ons/subscriptions/sub-1/reset-traffic', { targetPart: 'both' })).toEqual({
      status: 400,
      body: { message: 'addOnId is required' },
    });
  });
});

describe('the panel’s two refusals about the part reach the page as their code', () => {
  const RESET_PATH = '/api/internal/add-ons/subscriptions/sub-1/reset-traffic';
  const PURCHASE_PATH = '/api/internal/add-ons/purchase';
  const SENTENCES = {
    ADDON_TARGET_PART_REQUIRED: 'The part of the subscription the add-on is for was not chosen',
    ADDON_TARGET_PART_UNAVAILABLE: 'The add-on cannot be bought for this part of the subscription',
  } as const;
  const CODES = ['ADDON_TARGET_PART_REQUIRED', 'ADDON_TARGET_PART_UNAVAILABLE'] as const;

  it.each(CODES)('%s on the purchase', async (code) => {
    purchase.mockRejectedValueOnce(panelRefusal(PURCHASE_PATH, code));

    const response = await postPurchase({ targetPart: 'primary' });

    // The code and this route's own sentence; nothing the panel said beside them.
    expect(response).toEqual({ status: 400, body: { code, message: SENTENCES[code] } });
    expect(silentLogger.warn).toHaveBeenCalledWith({ code, upstreamStatus: 400 }, 'add-ons/purchase refused');
  });

  it.each(CODES)('%s on the free reset', async (code) => {
    claimFreeTrafficReset.mockRejectedValueOnce(panelRefusal(RESET_PATH, code));

    const response = await postReset();

    expect(response).toEqual({ status: 400, body: { code, message: SENTENCES[code] } });
    expect(JSON.stringify(response.body)).not.toContain(RESET_PATH);
    expect(silentLogger.warn).toHaveBeenCalledWith({ code, upstreamStatus: 400 }, 'add-ons/reset-traffic refused');
  });

  it.each([
    // A checkout's refusal is words about a payment nobody was making here.
    ['a refusal of the checkout', panelRefusal(RESET_PATH, 'ADDON_NOT_AVAILABLE')],
    ['a code the cabinet does not know', panelRefusal(RESET_PATH, 'SOMETHING_NEW')],
    ['the panel’s validation', new UpstreamError('POST', RESET_PATH, 400, JSON.stringify({ statusCode: 400, message: 'addOnId is required' }))],
    ['an outage', new UpstreamError('POST', RESET_PATH, 503, '<html>503</html>')],
    ['a failure that is not the panel’s answer', new Error('connect ECONNREFUSED ADDON_TARGET_PART_REQUIRED')],
  ])('the free reset keeps its generic answer for %s', async (_name, failure) => {
    claimFreeTrafficReset.mockRejectedValueOnce(failure);

    const response = await postReset({ targetPart: 'secondary' });

    expect(response).toEqual({ status: 502, body: { message: 'Traffic reset unavailable' } });
    expect(silentLogger.error).toHaveBeenCalledTimes(1);
  });
});
