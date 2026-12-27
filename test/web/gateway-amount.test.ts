import { describe, expect, it } from 'vitest';
import { gatewayRange, gatewayRefusal, isGatewayAmountRefusal } from '@/lib/gateway-amount';
import {
  extractCheckoutRefusalCode,
  resolveRenewalCheckoutError,
} from '../../src/api/routes/payments-errors.js';
import { UpstreamError } from '../../src/core/errors/upstream-error.js';

const t = ((key: string) => key) as Parameters<typeof gatewayRange>[0];
const limits = { currency: 'RUB', min: '100', max: '19000' };
describe('gateway amount after discounts', () => {
  it('preserves free and exact-boundary purchases, and compatibility with older panels', () => {
    for (const value of [0, '0', '100', 19000]) expect(gatewayRefusal(t, limits, value, 'RUB')).toBeNull();
    expect(gatewayRefusal(t, undefined, '25', 'RUB')).toBeNull();
    expect(gatewayRange(t, undefined)).toBeNull();
    expect(gatewayRange(t, limits)).toBe('purchase.gateway.range');
  });
  it('distinguishes minimum, maximum, mismatched currency and very small crypto prices', () => {
    expect(gatewayRefusal(t, limits, '25', 'RUB')).toBe('purchase.gateway.low');
    expect(gatewayRefusal(t, limits, '19000.01', 'RUB')).toBe('purchase.gateway.high');
    expect(gatewayRefusal(t, limits, 250, 'USD')).toBe('purchase.gateway.amountChanged');
    expect(gatewayRefusal(t, { currency: 'BTC', min: '0.00000002', max: null }, 1e-8, 'BTC')).toBe(
      'purchase.gateway.low',
    );
  });
  it('recognises typed panel refusals only and does not forward the upstream response', () => {
    for (const code of [
      'GATEWAY_AMOUNT_BELOW_MIN',
      'GATEWAY_AMOUNT_ABOVE_MAX',
      'GATEWAY_LIMITS_CURRENCY_CHANGED',
    ]) {
      const body = JSON.stringify({ code, message: 'private' });
      expect(extractCheckoutRefusalCode(body)).toBe(code);
      const answer = resolveRenewalCheckoutError({ body, status: 400 } as UpstreamError);
      expect(answer?.status).toBe(400);
      expect(answer?.body.message).not.toContain('private');
      expect(isGatewayAmountRefusal({ response: { data: answer?.body } })).toBe(true);
    }
    expect(isGatewayAmountRefusal({ response: { data: { code: 'OTHER' } } })).toBe(false);
  });
});
