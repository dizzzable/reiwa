/**
 * Whether a partner balance can pay this sum.
 *
 * A plan change is paid from the partner balance exactly as a purchase and a
 * renewal are — the panel accepts `UPGRADE` through the same gate — but the
 * upgrade review never offered the button. Offering it on weaker terms than the
 * panel's would be worse than not offering it: a press the panel refuses costs
 * the buyer a password-recovery hold notice to explain. So the check is the
 * panel's own: an ACTIVE partner, balance payments switched on, the balance in
 * THIS quote's currency, and enough of it.
 */

import { describe, expect, it } from 'vitest';

import { canPayWithPartnerBalance, type PartnerBalanceSource } from '../src/lib/partner-balance-eligibility';

const PARTNER: PartnerBalanceSource = {
  isActive: true,
  balancePaymentEnabled: true,
  balanceCurrency: 'USD',
  // 25.00 in cents.
  balance: 2500,
};

describe('canPayWithPartnerBalance', () => {
  it('accepts a sum the balance covers, in the balance currency', () => {
    expect(canPayWithPartnerBalance(PARTNER, 24.99, 'USD')).toBe(true);
    expect(canPayWithPartnerBalance(PARTNER, 25, 'USD')).toBe(true);
  });

  it('refuses a sum above the balance by one kopeck', () => {
    expect(canPayWithPartnerBalance(PARTNER, 25.01, 'USD')).toBe(false);
  });

  it('refuses another currency', () => {
    // The panel would refuse it too: paying in a currency the balance is not in
    // is not a rounding question.
    expect(canPayWithPartnerBalance(PARTNER, 10, 'RUB')).toBe(false);
  });

  it('refuses an inactive partner, or balance payments switched off', () => {
    expect(canPayWithPartnerBalance({ ...PARTNER, isActive: false }, 10, 'USD')).toBe(false);
    expect(canPayWithPartnerBalance({ ...PARTNER, balancePaymentEnabled: false }, 10, 'USD')).toBe(false);
    expect(canPayWithPartnerBalance({ ...PARTNER, balanceCurrency: null }, 10, 'USD')).toBe(false);
  });

  it('has nothing to offer without a partner, or for a free sum', () => {
    expect(canPayWithPartnerBalance(null, 10, 'USD')).toBe(false);
    expect(canPayWithPartnerBalance(undefined, 10, 'USD')).toBe(false);
    expect(canPayWithPartnerBalance(PARTNER, 0, 'USD')).toBe(false);
    expect(canPayWithPartnerBalance(PARTNER, Number.NaN, 'USD')).toBe(false);
  });
});
