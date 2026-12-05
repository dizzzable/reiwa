// @vitest-environment node

/**
 * «Цены в кабинете» — the reader behind the effective monthly rate
 * (owner, 05.12.2026).
 *
 * Two things are load-bearing and neither is obvious from the UI:
 *
 *  - months are counted as a CUSTOMER counts them (365 days = 12 months, 90 = 3),
 *    because `days / 30` would print a yearly plan's rate 1.4 % below the price
 *    divided by twelve — a number nobody can reproduce from the receipt;
 *  - the reader is TOTAL: a malformed value reads as the shipped behaviour (the
 *    period total), never as a reason to throw the operator's config away.
 */
import { describe, expect, it } from "vitest";

import {
  DEFAULT_PRICE_DISPLAY,
  effectiveMonthlyRate,
  periodMonths,
  resolvePriceDisplay,
  showsMonthlyRate,
} from "../src/lib/price-display";

describe("periodMonths", () => {
  it("counts months the way the receipt does", () => {
    expect(periodMonths(30)).toBe(1);
    expect(periodMonths(90)).toBe(3);
    expect(periodMonths(180)).toBe(6);
    expect(periodMonths(365)).toBe(12);
    // A 400-day term is still a year for the purpose of a rate.
    expect(periodMonths(400)).toBe(12);
  });

  it("never divides by zero", () => {
    expect(periodMonths(0)).toBe(1);
    expect(periodMonths(-10)).toBe(1);
    expect(periodMonths(Number.NaN)).toBe(1);
  });
});

describe("effectiveMonthlyRate", () => {
  it("divides the period price by its months", () => {
    expect(effectiveMonthlyRate(30, 90)).toBe(10);
    expect(effectiveMonthlyRate(96, 365)).toBe(8);
  });

  it("is shown only for a period of at least a month", () => {
    expect(showsMonthlyRate(30)).toBe(true);
    expect(showsMonthlyRate(7)).toBe(false);
    expect(showsMonthlyRate(0)).toBe(false);
  });
});

describe("resolvePriceDisplay", () => {
  it("answers the shipped pair for nothing at all", () => {
    expect(resolvePriceDisplay(undefined)).toEqual(DEFAULT_PRICE_DISPLAY);
    expect(resolvePriceDisplay("nonsense")).toEqual(DEFAULT_PRICE_DISPLAY);
  });

  it("reads both switches", () => {
    expect(resolvePriceDisplay({ emr: true, showPeriodTotal: false })).toEqual({
      emr: true,
      showPeriodTotal: false,
    });
  });

  it("keeps the total when only the rate was switched on", () => {
    // The total is the honest half: an operator turning EMR on must not lose it
    // by omission.
    expect(resolvePriceDisplay({ emr: true })).toEqual({ emr: true, showPeriodTotal: true });
  });

  it("refuses a non-boolean", () => {
    expect(resolvePriceDisplay({ emr: "yes" })).toEqual(DEFAULT_PRICE_DISPLAY);
  });
});
