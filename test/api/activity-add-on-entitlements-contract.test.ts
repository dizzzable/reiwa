import { describe, expect, it } from 'vitest';

import {
  ActivityNamespace,
  type AddOnEntitlementsResponse,
} from '../../src/infrastructure/admin-client/namespaces/activity.js';

const RESPONSE = {
  entitlements: [
    {
      id: 'ent-1',
      subscriptionId: 'sub-1',
      addOnId: null,
      receiptName: 'Legacy 50 GB',
      type: 'EXTRA_TRAFFIC',
      valuePerUnit: 50,
      quantity: 1,
      lifetime: 'UNTIL_SUBSCRIPTION_END',
      state: 'ACTIVE',
      currency: 'USD',
      totalAmount: '2.50',
      purchasedAt: '2026-07-01T00:00:00.000Z',
      activatedAt: '2026-07-01T00:00:00.000Z',
      expiresAt: null,
    },
  ],
} satisfies AddOnEntitlementsResponse;

describe('ActivityNamespace add-on entitlement contract', () => {
  it('returns the typed exact history shape and forwards canonical identity', async () => {
    const calls: Array<{ method: string; path: string }> = [];
    const namespace = new ActivityNamespace({
      request: async (method: string, path: string) => {
        calls.push({ method, path });
        return RESPONSE;
      },
    } as never);

    const result: AddOnEntitlementsResponse = await namespace.getAddOnEntitlements({ userId: 'user-1' });

    expect(calls).toEqual([
      {
        method: 'GET',
        path: '/api/internal/user/add-on-entitlements?userId=user-1',
      },
    ]);
    expect(result).toEqual(RESPONSE);
    expect(result.entitlements[0]?.addOnId).toBeNull();
  });

  it('passes the bound, the reset instant and the zone through untouched (stage 4)', async () => {
    // «Мои опции» shows a reset add-on at the reset, on the operator's clock.
    // The route parses nothing, so these reach the SPA exactly as the panel
    // sends them — the typed shape is what says they are there to read.
    const stageFour = {
      displayTimeZone: 'Europe/Moscow',
      entitlements: [
        {
          ...RESPONSE.entitlements[0],
          id: 'ent-reset',
          lifetime: 'UNTIL_NEXT_RESET',
          expiresAt: '2026-10-01T00:50:00.000Z',
          endsBound: 'reset',
          resetAt: '2026-10-01T00:20:00.000Z',
        },
        {
          ...RESPONSE.entitlements[0],
          id: 'ent-legacy',
          endsBound: null,
          resetAt: null,
        },
      ],
    } satisfies AddOnEntitlementsResponse;
    const namespace = new ActivityNamespace({ request: async () => stageFour } as never);

    const result: AddOnEntitlementsResponse = await namespace.getAddOnEntitlements({ userId: 'user-1' });

    expect(result).toEqual(stageFour);
    expect(result.displayTimeZone).toBe('Europe/Moscow');
    expect(result.entitlements[0]?.endsBound).toBe('reset');
    expect(result.entitlements[0]?.resetAt).toBe('2026-10-01T00:20:00.000Z');
    expect(result.entitlements[1]?.endsBound).toBeNull();
  });

  it('passes the part of a two-part subscription through untouched', async () => {
    // Traffic on a subscription of two parts is bought for ONE of them, and
    // «Мои опции» says which. As above, the route parses nothing: the field
    // reaches the SPA as the panel sends it, and is simply not there for a
    // subscription of one part.
    const twoParts = {
      entitlements: [
        { ...RESPONSE.entitlements[0], id: 'ent-bypass', targetPart: 'secondary' },
        { ...RESPONSE.entitlements[0], id: 'ent-usual', targetPart: 'primary' },
        { ...RESPONSE.entitlements[0], id: 'ent-plain' },
      ],
    } satisfies AddOnEntitlementsResponse;
    const namespace = new ActivityNamespace({ request: async () => twoParts } as never);

    const result: AddOnEntitlementsResponse = await namespace.getAddOnEntitlements({ userId: 'user-1' });

    expect(result).toEqual(twoParts);
    expect(result.entitlements.map((entitlement) => entitlement.targetPart)).toEqual(['secondary', 'primary', undefined]);
    expect('targetPart' in result.entitlements[2]!).toBe(false);
  });

  it('uses the canonical web identity for notification writes', async () => {
    const calls: Array<{
      method: string;
      path: string;
      body: unknown;
    }> = [];
    const namespace = new ActivityNamespace({
      request: async (method: string, path: string, body: unknown) => {
        calls.push({ method, path, body });
        return { ok: true };
      },
    } as never);

    await namespace.markAllRead({ userId: 'user-1', telegramId: 'stale-telegram' });
    await namespace.markRead({ userId: 'user-1', telegramId: 'stale-telegram' }, 'notice/1');
    await namespace.markAllRead({ telegramId: 'legacy-telegram' });

    expect(calls).toEqual([
      {
        method: 'POST',
        path: '/api/internal/user/notifications/read-all',
        body: { userId: 'user-1' },
      },
      {
        method: 'POST',
        path: '/api/internal/user/notifications/notice%2F1/read',
        body: { userId: 'user-1' },
      },
      {
        method: 'POST',
        path: '/api/internal/user/notifications/read-all',
        body: { telegramId: 'legacy-telegram' },
      },
    ]);
  });
});
