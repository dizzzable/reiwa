/**
 * Which price row an add-on's card prints.
 *
 * The card used to print `prices[0]` — the first row of whatever order the
 * panel's query returned, which is no order at all — so the same add-on could
 * read «99 ₽» on a cabinet priced in dollars while the very next step priced it
 * in the gateway's currency. The rule is the one every other price in the bundle
 * follows: the cabinet's currency first, and the old behaviour (whatever the row
 * holds) only when the operator priced the add-on in some other currency.
 */

import { describe, expect, it } from 'vitest';

import { pickAddOnPrice } from '../src/features/addons/addon-price';

const PRICES = [
  { currency: 'RUB', price: '99.00' },
  { currency: 'USD', price: '2.00' },
];

describe('pickAddOnPrice', () => {
  it('takes the cabinet\'s currency, not the first row', () => {
    expect(pickAddOnPrice(PRICES, 'USD')?.price).toBe('2.00');
  });

  it('falls back to the first row when the add-on is priced in another currency only', () => {
    expect(pickAddOnPrice(PRICES, 'EUR')?.currency).toBe('RUB');
  });

  it('says nothing for an add-on with no prices at all', () => {
    expect(pickAddOnPrice([], 'USD')).toBeNull();
  });
});
