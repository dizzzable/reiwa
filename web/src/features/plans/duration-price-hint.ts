/**
 * What a single term of a plan costs, read off the PUBLIC CATALOG.
 *
 * Both wizards show their terms before anything is quoted: the purchase step
 * has always printed a price per term, while the renewal and upgrade steps
 * printed only «30 дней» and left the money for the review. The catalog every
 * one of these screens already holds carries exactly the numbers a quote would
 * produce — the same plan, the same per-plan discount, the same gateway rows —
 * so a term can be priced from it without a second quote per term.
 *
 * Nothing here calculates. It selects a row, and says "nothing" when the plan is
 * not in the catalog (a withdrawn target, a plan-less subscription whose tariff
 * is being picked) or when this panel publishes no price for the term at all.
 */
import type { Plan } from "@/types/api";
import { pickDurationPrice } from "@/lib/price-display";

export interface DurationPriceHint {
  readonly currency: string;
  /** What the term costs today. */
  readonly amount: number;
  /** What it cost before the discount; equal to `amount` when there is none. */
  readonly originalAmount: number;
  readonly discountPercent: number;
  readonly discountSource: string;
  /**
   * Points this term earns, straight from the catalog — the panel computes them
   * with the same function that credits them, so this is not an estimate. `0`
   * when the panel says nothing about them.
   */
  readonly cashbackPoints: number;
}

/**
 * The hint for one term of one plan, in the currency the buyer is shown.
 *
 * Ordering of currencies is `pickDurationPrice`'s: the preferred one, then USD,
 * then RUB, then whatever the row holds — no conversion, only selection.
 */
export function findDurationPriceHint(
  plans: readonly Plan[] | undefined,
  planId: string | number | null | undefined,
  days: number | null | undefined,
  preferredCurrency: string,
): DurationPriceHint | null {
  if (plans === undefined || planId === null || planId === undefined) return null;
  if (typeof days !== "number" || !Number.isFinite(days)) return null;
  const plan = plans.find((candidate) => String(candidate.id) === String(planId));
  if (plan === undefined) return null;
  const duration = plan.durations.find((candidate) => candidate.days === days);
  if (duration === undefined) return null;
  const points =
    typeof duration.cashbackPoints === "number" && Number.isFinite(duration.cashbackPoints)
      ? duration.cashbackPoints
      : 0;
  const gatewayRow = pickDurationPrice(duration.prices, preferredCurrency);
  if (gatewayRow !== null) {
    const amount = Number(gatewayRow.price);
    if (!Number.isFinite(amount)) return null;
    const originalAmount =
      gatewayRow.originalPrice !== undefined && Number.isFinite(Number(gatewayRow.originalPrice))
        ? Number(gatewayRow.originalPrice)
        : amount;
    return {
      currency: gatewayRow.currency,
      amount,
      originalAmount,
      discountPercent: gatewayRow.discountPercent ?? 0,
      discountSource: gatewayRow.discountSource ?? "NONE",
      cashbackPoints: points,
    };
  }
  // No gateway priced this term (none is active, or none carries the currency).
  // The catalog's gateway-independent display prices are what the tariff card
  // falls back to for the same reason; they carry no discount.
  const displayRow = pickDurationPrice(
    (plan.displayPrices ?? []).filter((price) => price.days === days),
    preferredCurrency,
  );
  if (displayRow === null) return null;
  const amount = Number(displayRow.price);
  if (!Number.isFinite(amount)) return null;
  return {
    currency: displayRow.currency,
    amount,
    originalAmount: amount,
    discountPercent: 0,
    discountSource: "NONE",
    cashbackPoints: points,
  };
}

/**
 * The points a purchase of this plan and term earns, or `0`.
 *
 * Read from `durations[].cashbackPoints`, which the panel computes for the
 * price the card shows — already discount-aware, already `null` for a buyer
 * who earns none (an active partner). A review that sums several subscriptions
 * adds these up; a panel older than the field simply yields `0` everywhere.
 *
 * Deliberately independent of a price row: a term the panel priced only in the
 * panel (no gateway at all) still earns its points.
 */
export function planDurationPoints(
  plans: readonly Plan[] | undefined,
  planId: string | number | null | undefined,
  days: number | null | undefined,
): number {
  if (plans === undefined || planId === null || planId === undefined) return 0;
  if (typeof days !== "number" || !Number.isFinite(days)) return 0;
  const duration = plans
    .find((candidate) => String(candidate.id) === String(planId))
    ?.durations.find((candidate) => candidate.days === days);
  const points = duration?.cashbackPoints;
  return typeof points === "number" && Number.isFinite(points) && points > 0 ? points : 0;
}
