/**
 * An add-on paid from the partner balance: when the page offers it, and what it
 * says when the purchase is refused, and where the wizard goes.
 *
 * The cabinet forwards the balance's own refusals as `{ code, message }`
 * (`src/api/routes/partner-errors.ts`, `PARTNER_BALANCE_ADDON_REFUSAL_CODES`,
 * restated here because that module is server code); the add-on's refusals —
 * withdrawn, changed, the part — are the checkout's and keep their answers
 * (`purchase-refusal.ts`). The recovery hold is worded by the page itself, as
 * on the other balance payments.
 */
import {
  answerAddOnPurchaseFailure,
  type AddOnPurchaseFailureAnswer,
} from "@/features/addons/purchase-refusal";
import type { EligibleAddOn } from "@/lib/api-client";
import { canPayWithPartnerBalance } from "@/lib/partner-balance-eligibility";

/**
 * The «gateway» the wizard holds when the partner balance pays: not a row of
 * the panel's gateways, never sent as one — the checkout step sends the
 * balance purchase instead (`payAddOnWithPartnerBalance`).
 */
export const PARTNER_BALANCE_METHOD = "PARTNER_BALANCE";

/**
 * The add-on's price in the partner balance's currency, when the balance can
 * pay it — the same rule the upgrade, renewal and purchase screens offer the
 * balance by (`canPayWithPartnerBalance`): an active partner, balance payments
 * on, a price row in the balance's own currency, and enough on the balance. A
 * free add-on is never paid from the balance.
 */
export function balancePriceFor(
  addOn: Pick<EligibleAddOn, "prices"> | null,
  partner: Parameters<typeof canPayWithPartnerBalance>[0],
): { readonly price: string; readonly currency: string } | null {
  if (addOn === null || partner === null || partner === undefined || partner.balanceCurrency === null) return null;
  const row = addOn.prices.find((p) => p.currency === partner.balanceCurrency);
  if (row === undefined) return null;
  return canPayWithPartnerBalance(partner, Number(row.price), row.currency) ? { price: row.price, currency: row.currency } : null;
}

export const PARTNER_BALANCE_ADDON_REFUSAL_CODES = [
  "INSUFFICIENT_PARTNER_BALANCE",
  "PARTNER_BALANCE_DISABLED",
  "PARTNER_BALANCE_NOT_AVAILABLE",
  "PARTNER_BALANCE_PAYMENT_IN_PROGRESS",
  "ADDON_NOT_DELIVERABLE",
] as const;

type BalanceRefusalCode = (typeof PARTNER_BALANCE_ADDON_REFUSAL_CODES)[number];

const ANSWERS: Readonly<Record<BalanceRefusalCode, AddOnPurchaseFailureAnswer>> = {
  // Back to the payment methods, the partner info read again: the balance
  // option disappears there when it no longer covers the price.
  INSUFFICIENT_PARTNER_BALANCE: { messageKey: "addons.refusal.balanceInsufficient", step: "gateway", reread: ["partner"] },
  PARTNER_BALANCE_DISABLED: { messageKey: "addons.refusal.balanceUnavailable", step: "gateway", reread: ["partner"] },
  PARTNER_BALANCE_NOT_AVAILABLE: { messageKey: "addons.refusal.balanceUnavailable", step: "gateway", reread: ["partner"] },
  // The first press is being paid: nothing to retry, the subscription will show it.
  PARTNER_BALANCE_PAYMENT_IN_PROGRESS: {
    messageKey: "addons.refusal.balanceInProgress",
    step: "review",
    reread: ["subscriptions", "partner"],
  },
  // The subscription changed under the purchase; the list read again says what it can take.
  ADDON_NOT_DELIVERABLE: { messageKey: "addons.refusal.notDeliverable", step: "addon", reread: ["eligibility", "subscriptions"] },
};

function balanceRefusalCode(error: unknown): BalanceRefusalCode | null {
  if (typeof error !== "object" || error === null) return null;
  const response = (error as { response?: { status?: unknown; data?: unknown } }).response;
  const status = response?.status;
  if (typeof status !== "number" || status < 400 || status > 599 || status === 401) return null;
  const data = response?.data;
  if (typeof data !== "object" || data === null) return null;
  const code = (data as { code?: unknown }).code;
  return (PARTNER_BALANCE_ADDON_REFUSAL_CODES as readonly unknown[]).includes(code) ? (code as BalanceRefusalCode) : null;
}

/** The answer to a failed balance purchase: the balance's refusals first, then the checkout's table. */
export function answerBalanceAddOnFailure(
  error: unknown,
  addOn?: { readonly type: string } | null,
): AddOnPurchaseFailureAnswer {
  const code = balanceRefusalCode(error);
  return code === null ? answerAddOnPurchaseFailure(error, addOn) : ANSWERS[code];
}
