/**
 * «ЦЕНЫ В КАБИНЕТЕ» on the two screens that were left out.
 *
 * The tariff card and the purchase step already print the effective monthly rate
 * (EMR). The renewal and upgrade reviews did not: they printed the sum billed for
 * the period and nothing else, so the two screens that confirm the money were the
 * two that could not be compared across terms. `priceRateParts` is the decision
 * every one of those places now shares.
 *
 * The cases that must NOT produce a rate are the reason this is a function rather
 * than an expression: a period shorter than a month has no monthly rate, and a
 * rate whose period total was removed by the operator must not silently reappear.
 */

import { describe, expect, it } from 'vitest';

import { priceRateParts } from '../src/lib/price-display';

const ON = { emr: true, showPeriodTotal: true };
const ON_WITHOUT_TOTAL = { emr: true, showPeriodTotal: false };
const OFF = { emr: false, showPeriodTotal: true };

describe('priceRateParts', () => {
  it('prints the period total when the section is off', () => {
    expect(priceRateParts(96, 365, OFF)).toEqual({
      headline: 96,
      perMonth: false,
      periodTotal: null,
    });
  });

  it('prints the monthly rate and keeps the period total beside it', () => {
    // 96 a year is 8 a month, and the 96 stays visible so the rate can be
    // checked against what is actually charged.
    expect(priceRateParts(96, 365, ON)).toEqual({
      headline: 8,
      perMonth: true,
      periodTotal: 96,
    });
    // A year is twelve months, not 365/30 = 12.17: rounding the months is what
    // makes the rate reproducible from the receipt.
    expect(priceRateParts(2970, 90, ON)).toEqual({
      headline: 990,
      perMonth: true,
      periodTotal: 2970,
    });
  });

  it('drops the period total when the operator removed it', () => {
    expect(priceRateParts(96, 365, ON_WITHOUT_TOTAL)).toEqual({
      headline: 8,
      perMonth: true,
      periodTotal: null,
    });
  });

  it('has no monthly rate for a period shorter than a month', () => {
    expect(priceRateParts(4, 7, ON)).toEqual({ headline: 4, perMonth: false, periodTotal: null });
  });

  it('never prints a non-number', () => {
    expect(priceRateParts(Number.NaN, 365, ON)).toEqual({
      headline: 0,
      perMonth: true,
      periodTotal: 0,
    });
  });
});
