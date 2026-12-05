/**
 * «ЦЕНЫ В КАБИНЕТЕ» — the period total, or the effective monthly rate (owner,
 * 05.12.2026).
 *
 * EMR is the number a customer actually compares across durations: a 3-month
 * plan at 2 970 is «990 в месяц». It is a DIVISION, not a discount — nothing
 * here changes what is charged, and the period total stays beside it unless the
 * operator removes it, so nobody is sold a rate they cannot check.
 *
 * Like every other section of the public config, this reader is TOTAL: the
 * cabinet's snapshot guard is all-or-nothing, so a malformed value must read as
 * the shipped behaviour (the total), never as a reason to throw the operator's
 * whole configuration away.
 */

export interface PriceDisplaySettings {
  /** Print the monthly equivalent instead of the period total. */
  readonly emr: boolean;
  /** With `emr` on, still print the period total. */
  readonly showPeriodTotal: boolean;
}

export const DEFAULT_PRICE_DISPLAY: PriceDisplaySettings = {
  // OFF: the shipped cabinet prints the price of the period it sells.
  emr: false,
  showPeriodTotal: true,
};

export function resolvePriceDisplay(value: unknown): PriceDisplaySettings {
  const record = isRecord(value) ? value : {};
  return {
    emr: readBoolean(record.emr, DEFAULT_PRICE_DISPLAY.emr),
    showPeriodTotal: readBoolean(record.showPeriodTotal, DEFAULT_PRICE_DISPLAY.showPeriodTotal),
  };
}

/**
 * How many months a duration bills for, as a customer counts them: 30 → 1,
 * 90 → 3, 180 → 6, 365 → 12.
 *
 * Rounding to whole months is deliberate. A year is billed as twelve months even
 * though it is 365 days, and a 30-day month as one — `days / 30` would print a
 * yearly plan's rate 1.4 % lower than the price divided by twelve, which is a
 * number nobody can reproduce from the receipt.
 */
export function periodMonths(days: number): number {
  if (!Number.isFinite(days) || days <= 0) return 1;
  if (days >= 360) return 12;
  return Math.max(1, Math.round(days / 30));
}

/** The period price divided by its months. */
export function effectiveMonthlyRate(amount: number, days: number): number {
  return amount / periodMonths(days);
}

/** A monthly rate is only a rate when the period is at least a month. */
export function showsMonthlyRate(days: number): boolean {
  return Number.isFinite(days) && days >= 30;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}
