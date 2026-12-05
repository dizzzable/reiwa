/**
 * What a term costs and what it earns, read off the public catalog.
 *
 * Both wizards show their terms before anything is quoted. The purchase step has
 * always printed a price per term; the renewal and upgrade steps printed only
 * «30 дней» and left the money for the review — so the two screens where a
 * subscriber is choosing between a month and a year, the one decision a price
 * per term exists to inform, said nothing. The catalog each of those screens
 * already holds carries exactly the numbers a quote would produce.
 *
 * The refusal cases matter as much as the prices: a withdrawn target, a term the
 * catalogue does not list, and a term priced only in the panel (no gateway) must
 * each be answered the way the screen can render — `null` for the price hint, and
 * a real fallback for points.
 */

import { describe, expect, it } from 'vitest';

import { findDurationPriceHint, planDurationPoints } from '../src/features/plans/duration-price-hint';
import type { Plan, PlanDuration } from '../src/types/api';

function duration(
  id: string,
  days: number,
  prices: PlanDuration['prices'],
  cashbackPoints?: number | null,
): PlanDuration {
  return {
    id,
    days,
    prices,
    ...(cashbackPoints === undefined ? {} : { cashbackPoints }),
  };
}

function plan(overrides: Partial<Plan> = {}): Plan {
  return {
    id: "plan-1",
    name: 'Basic',
    description: null,
    tag: null,
    type: 'UNLIMITED',
    availability: 'AVAILABLE',
    trafficLimit: null,
    deviceLimit: null,
    trafficLimitStrategy: 'NO_RESET',
    orderIndex: 0,
    durations: [
      duration('d30', 30, [{ currency: 'USD', price: '10.00' }], 10),
      duration('d365', 365, [{ currency: 'USD', price: '96.00' }], 96),
    ],
    ...overrides,
  };
}

describe('findDurationPriceHint', () => {
  it('reads the price and the points of the term it was asked about', () => {
    const hint = findDurationPriceHint([plan()], 'plan-1', 365, 'USD');

    expect(hint).toEqual({
      currency: 'USD',
      amount: 96,
      originalAmount: 96,
      discountPercent: 0,
      discountSource: 'NONE',
      cashbackPoints: 96,
    });
  });

  it('prefers the buyer\'s currency, then USD, then RUB, then what the row holds', () => {
    const priced = plan({
      durations: [
        duration('d30', 30, [
          { currency: 'EUR', price: '9.00' },
          { currency: 'USD', price: '10.00' },
          { currency: 'RUB', price: '900.00' },
        ]),
      ],
    });

    expect(findDurationPriceHint([priced], 'plan-1', 30, 'RUB')?.currency).toBe('RUB');
    expect(findDurationPriceHint([priced], 'plan-1', 30, 'EUR')?.currency).toBe('EUR');
    expect(findDurationPriceHint([priced], 'plan-1', 30, 'USDT')?.currency).toBe('USD');
  });

  it('keeps the discount the catalog priced with', () => {
    const discounted = plan({
      durations: [
        duration('d30', 30, [
          {
            currency: 'USD',
            price: '8.00',
            originalPrice: '10.00',
            discountPercent: 20,
            discountSource: 'PURCHASE',
          },
        ]),
      ],
    });

    const hint = findDurationPriceHint([discounted], 'plan-1', 30, 'USD');

    expect(hint?.amount).toBe(8);
    expect(hint?.originalAmount).toBe(10);
    expect(hint?.discountPercent).toBe(20);
    expect(hint?.discountSource).toBe('PURCHASE');
  });

  it('falls back to the operator\'s display prices when no gateway priced the term', () => {
    // A panel with no active gateway still advertises «от X» on the card from
    // these. They carry no discount, and the hint says so rather than inventing
    // one; the points still come from the term itself.
    const noGateway = plan({
      durations: [duration('d30', 30, [], 10)],
      displayPrices: [{ currency: 'RUB', price: '990.00', days: 30 }],
    });

    const hint = findDurationPriceHint([noGateway], 'plan-1', 30, 'RUB');

    expect(hint).toEqual({
      currency: 'RUB',
      amount: 990,
      originalAmount: 990,
      discountPercent: 0,
      discountSource: 'NONE',
      cashbackPoints: 10,
    });
  });

  it('says nothing about a term it cannot price or find', () => {
    const unpriced = plan({ durations: [duration('d30', 30, [])], displayPrices: [] });

    // Not in the catalogue — a withdrawn target.
    expect(findDurationPriceHint([plan()], 'plan-gone', 30, 'USD')).toBeNull();
    // A term this plan does not offer.
    expect(findDurationPriceHint([plan()], 'plan-1', 7, 'USD')).toBeNull();
    // No catalogue at all (still loading, or the read failed).
    expect(findDurationPriceHint(undefined, 'plan-1', 30, 'USD')).toBeNull();
    // Nothing priced the term in any currency.
    expect(findDurationPriceHint([unpriced], 'plan-1', 30, 'USD')).toBeNull();
  });
});

describe('planDurationPoints', () => {
  it('reads the exact points of this term', () => {
    expect(planDurationPoints([plan()], 'plan-1', 30)).toBe(10);
    expect(planDurationPoints([plan()], 'plan-1', 365)).toBe(96);
  });

  it('says nothing when the panel says nothing', () => {
    // An older panel, cashback switched off, or a buyer who earns none: each
    // reads as 0 rather than as a wrong number.
    const withoutPoints = plan({ durations: [duration('d30', 30, [{ currency: 'USD', price: '10.00' }])] });

    expect(planDurationPoints([withoutPoints], 'plan-1', 30)).toBe(0);
    expect(planDurationPoints([plan({ durations: [duration('d30', 30, [], null)] })], 'plan-1', 30)).toBe(0);
    expect(planDurationPoints(undefined, 'plan-1', 30)).toBe(0);
    expect(planDurationPoints([plan()], 'plan-gone', 30)).toBe(0);
    expect(planDurationPoints([plan()], 'plan-1', null)).toBe(0);
  });

  it('still answers for a term the panel priced only in the panel', () => {
    // No gateway row at all: the price hint refuses, the points do not.
    const noGateway = plan({
      durations: [duration('d30', 30, [], 42)],
      displayPrices: [],
    });

    expect(findDurationPriceHint([noGateway], 'plan-1', 30, 'USD')).toBeNull();
    expect(planDurationPoints([noGateway], 'plan-1', 30)).toBe(42);
  });
});
