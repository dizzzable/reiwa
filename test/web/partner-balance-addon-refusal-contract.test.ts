import { describe, expect, it } from 'vitest';

import { PARTNER_BALANCE_ADDON_REFUSAL_CODES as PAGE_CODES } from '@/features/addons/balance-payment';

import { PARTNER_BALANCE_ADDON_REFUSAL_CODES as ROUTE_CODES } from '../../src/api/routes/partner-errors.js';

/**
 * The balance refusals of an add-on paid from the partner balance are listed
 * twice — by the route that forwards them (server code) and by the page that
 * words them (browser bundle). A code one side has and the other lacks is
 * either never forwarded or never worded.
 */
describe('partner-balance add-on refusals: route and page agree', () => {
  it('the same codes on both sides', () => {
    expect([...PAGE_CODES].sort()).toEqual([...ROUTE_CODES].sort());
  });
});
