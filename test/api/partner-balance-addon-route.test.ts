import http from 'node:http';
import express from 'express';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { createPartnerRouter } from '../../src/api/routes/partner.js';
import { UpstreamError } from '../../src/core/errors/upstream-error.js';

/**
 * `POST /partner/pay-addon` — an add-on bought with the partner balance.
 *
 * Driven through the real router with the admin client doubled: what reaches
 * the panel (the selection, the key, the part, the identity — never a price),
 * what the browser receives for each refusal the panel names, and that a
 * request without a key never reaches the panel at all.
 */

const PANEL_PATH = '/api/internal/add-ons/partner-balance/purchase';

const purchaseWithPartnerBalance = vi.fn();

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
  // `requireMode` fails open without a policy source; the gate is not under test.
  app.locals['adminClient'] = null;
  app.use((req, _res, next) => {
    req.webSession = { userId: 'user-cuid-1', createdAt: 0, ip: '127.0.0.1', lastActivity: 0 };
    (req as unknown as { log: typeof silentLogger }).log = silentLogger;
    next();
  });
  app.use(
    '/api/v1',
    createPartnerRouter({
      adminClient: { addOns: { purchaseWithPartnerBalance } } as never,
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
  purchaseWithPartnerBalance.mockReset();
  silentLogger.warn.mockClear();
});

async function post(body: Record<string, unknown>): Promise<{ status: number; body: unknown }> {
  const raw = JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: '/api/v1/partner/pay-addon',
        method: 'POST',
        headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw) },
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => {
          data += chunk;
        });
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body: data.length > 0 ? JSON.parse(data) : null }));
      },
    );
    req.on('error', reject);
    req.end(raw);
  });
}

const SELECTION = { addOnId: 'addon-1', subscriptionId: 'sub-1', idempotencyKey: 'key-1', expectedAddOnRevision: 3 };

function panelRefusal(status: number, code: string, message = 'panel words that must not leak'): UpstreamError {
  return new UpstreamError(
    'POST',
    PANEL_PATH,
    status,
    JSON.stringify({ statusCode: status, message, errorCode: code, code, path: PANEL_PATH }),
  );
}

describe('POST /partner/pay-addon', () => {
  it('forwards the selection, the key and the part, and answers with the payment', async () => {
    const paid = {
      paymentId: 'pay-1',
      transactionStatus: 'COMPLETED',
      gatewayType: 'PARTNER_BALANCE',
      purchaseType: 'ADDITIONAL',
      amount: '99',
      currency: 'RUB',
      checkoutUrl: null,
      providerMode: 'NONE',
      createdAt: '2026-12-07T00:00:00.000Z',
    };
    purchaseWithPartnerBalance.mockResolvedValueOnce(paid);
    const response = await post({ ...SELECTION, targetPart: 'secondary', amount: 1 });
    expect(response.status).toBe(200);
    expect(response.body).toEqual(paid);
    expect(purchaseWithPartnerBalance).toHaveBeenCalledTimes(1);
    const sent = purchaseWithPartnerBalance.mock.calls[0]![0] as Record<string, unknown>;
    expect(sent).toMatchObject({
      identity: { userId: 'user-cuid-1' },
      addOnId: 'addon-1',
      subscriptionId: 'sub-1',
      idempotencyKey: 'key-1',
      expectedAddOnRevision: 3,
      targetPart: 'secondary',
    });
    // The browser names no price: the panel prices it.
    expect(sent).not.toHaveProperty('amount');
  });

  it('refuses a request without a key before the panel is asked', async () => {
    const response = await post({ addOnId: 'addon-1', subscriptionId: 'sub-1' });
    expect(response.status).toBe(400);
    expect(purchaseWithPartnerBalance).not.toHaveBeenCalled();
  });

  it('refuses a part that is not one of the two names', async () => {
    const response = await post({ ...SELECTION, targetPart: 'both' });
    expect(response.status).toBe(400);
    expect(purchaseWithPartnerBalance).not.toHaveBeenCalled();
  });

  it.each([
    [400, 'INSUFFICIENT_PARTNER_BALANCE', 400],
    [403, 'PARTNER_BALANCE_DISABLED', 409],
    [403, 'PARTNER_BALANCE_NOT_AVAILABLE', 409],
    [409, 'PARTNER_BALANCE_PAYMENT_IN_PROGRESS', 409],
    [409, 'ADDON_NOT_DELIVERABLE', 409],
    [400, 'ADDON_TARGET_PART_REQUIRED', 400],
    [409, 'ADDON_REVISION_CONFLICT', 409],
    [409, 'IDEMPOTENCY_KEY_CONFLICT', 409],
  ])('panel %i %s → %i with the code and none of the panel words', async (upstream, code, answer) => {
    purchaseWithPartnerBalance.mockRejectedValueOnce(panelRefusal(upstream, code));
    const response = await post(SELECTION);
    expect(response.status).toBe(answer);
    expect((response.body as { code?: string }).code).toBe(code);
    expect(JSON.stringify(response.body)).not.toContain('panel words');
  });

  it('the recovery hold keeps its code and its end', async () => {
    const holdUntil = new Date(Date.now() + 86_400_000).toISOString();
    purchaseWithPartnerBalance.mockRejectedValueOnce(
      new UpstreamError(
        'POST',
        PANEL_PATH,
        400,
        JSON.stringify({ statusCode: 400, code: 'WITHDRAWAL_HOLD_AFTER_RECOVERY', holdUntil, message: 'held' }),
      ),
    );
    const response = await post(SELECTION);
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ code: 'WITHDRAWAL_HOLD_AFTER_RECOVERY', holdUntil });
  });

  it('anything else is the generic failure', async () => {
    purchaseWithPartnerBalance.mockRejectedValueOnce(panelRefusal(400, 'SOMETHING_ELSE'));
    const response = await post(SELECTION);
    expect(response.status).toBe(400);
    expect((response.body as { code?: string }).code).toBeUndefined();
  });
});
