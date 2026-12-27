/**
 * What the add-on purchase says when the panel refuses it, and where the
 * wizard goes next.
 *
 * The cabinet forwards a refusal the panel names as `{ code, message }`
 * (`src/api/routes/add-on-purchase-errors.ts`); everything else still arrives
 * as the generic «Add-on purchase failed». Each code gets words that say what
 * happened and the next step — choose another add-on, another payment method,
 * renew the subscription first, wait — and the wizard returns to the step
 * where that step is taken, with what went stale read again. A failure without
 * a known code keeps today's answer: «Не удалось создать платёж. Попробуйте
 * позже.» and the confirmation screen.
 */
import type { AddOnStep } from "@/stores/addons.store";

/**
 * Mirrors `ADD_ON_PURCHASE_REFUSAL_CODES` in
 * `src/api/routes/add-on-purchase-errors.ts`, which the cabinet forwards.
 * Restated rather than imported: this module is in the browser bundle and that
 * one is server code. `test/web/add-on-purchase-refusal-contract.test.ts`
 * compares the two lists.
 */
export const ADD_ON_PURCHASE_REFUSAL_CODES = [
  "ADDON_LIFETIME_UNAVAILABLE",
  "ADDON_NOT_AVAILABLE",
  "ADDON_ALREADY_UNLIMITED",
  "ADDON_SUBSCRIPTION_NOT_ACTIVE",
  "ADDON_NO_PRICE_FOR_GATEWAY",
  "ADDON_REVISION_CONFLICT",
  "ADDON_TARGET_PART_REQUIRED",
  "ADDON_TARGET_PART_UNAVAILABLE",
  "IDEMPOTENCY_KEY_CONFLICT",
  "PROVIDER_OUTCOME_UNKNOWN",
  "GATEWAY_AMOUNT_BELOW_MIN",
  "GATEWAY_AMOUNT_ABOVE_MAX",
  "GATEWAY_LIMITS_CURRENCY_CHANGED",
  "PAYMENT_GATEWAY_NOT_ACTIVE",
  "PAYMENT_GATEWAY_NOT_CONFIGURED",
  "PAYMENT_GATEWAY_CHANNEL_UNSUPPORTED",
  "PAYMENT_GATEWAY_CURRENCY_UNSUPPORTED",
  "PURCHASES_DISABLED",
  "SERVICE_RESTRICTED",
] as const;

export type AddOnPurchaseRefusalCode = (typeof ADD_ON_PURCHASE_REFUSAL_CODES)[number];

/** What the page reads again before the subscriber takes the next step. */
export type AddOnPurchaseReread = "eligibility" | "gateways" | "subscriptions" | "policy" | "partner";

export interface AddOnPurchaseFailureAnswer {
  /** The toast, as an i18n key. */
  readonly messageKey: string;
  /** Where the wizard goes: the step at which the next step is taken. */
  readonly step: AddOnStep;
  readonly reread: readonly AddOnPurchaseReread[];
}

/** Today's answer, for everything without a known code. */
export const GENERIC_ADD_ON_PURCHASE_FAILURE: AddOnPurchaseFailureAnswer = {
  messageKey: "addons.purchaseError",
  step: "review",
  reread: [],
};

const ANSWERS: Readonly<Record<AddOnPurchaseRefusalCode, AddOnPurchaseFailureAnswer>> = {
  // Withheld by the listing too, so the list read again no longer offers it.
  ADDON_LIFETIME_UNAVAILABLE: { messageKey: "addons.refusal.unavailable", step: "addon", reread: ["eligibility"] },
  ADDON_NOT_AVAILABLE: { messageKey: "addons.refusal.unavailable", step: "addon", reread: ["eligibility"] },
  ADDON_ALREADY_UNLIMITED: { messageKey: "addons.refusal.alreadyUnlimited", step: "addon", reread: ["eligibility"] },
  // The subscription list shows active subscriptions only.
  ADDON_SUBSCRIPTION_NOT_ACTIVE: {
    messageKey: "addons.refusal.subscriptionInactive",
    step: "subscriptions",
    reread: ["subscriptions", "eligibility"],
  },
  // Back to the list, not the payment methods: the add-on held by the wizard
  // carries the prices the methods are filtered by, and those are the stale ones.
  ADDON_NO_PRICE_FOR_GATEWAY: { messageKey: "addons.refusal.changed", step: "addon", reread: ["eligibility"] },
  ADDON_REVISION_CONFLICT: { messageKey: "addons.refusal.changed", step: "addon", reread: ["eligibility"] },
  // A subscription of two parts, and the purchase named neither. The
  // confirmation asks before the payment, so the add-on the wizard holds was
  // read before there were two parts to choose from and has no choice to
  // offer: back to the list read again, where the add-on picked anew carries
  // the parts and the confirmation asks.
  ADDON_TARGET_PART_REQUIRED: {
    messageKey: "addons.refusal.targetPartRequired",
    step: "addon",
    reread: ["eligibility"],
  },
  // The part chosen can no longer take the add-on (its limit was lifted, the
  // plan changed): the list read again says which parts can.
  ADDON_TARGET_PART_UNAVAILABLE: {
    messageKey: "addons.refusal.targetPartUnavailable",
    step: "addon",
    reread: ["eligibility"],
  },
  // The confirmation mints a fresh key on the next «Перейти к оплате».
  IDEMPOTENCY_KEY_CONFLICT: { messageKey: "addons.refusal.attemptOutdated", step: "review", reread: [] },
  PROVIDER_OUTCOME_UNKNOWN: { messageKey: "addons.refusal.providerNoAnswer", step: "review", reread: [] },
  GATEWAY_AMOUNT_BELOW_MIN: {messageKey:"purchase.gateway.amountChanged", step:"gateway", reread:["gateways"]},
  GATEWAY_AMOUNT_ABOVE_MAX: {messageKey:"purchase.gateway.amountChanged", step:"gateway", reread:["gateways"]},
  GATEWAY_LIMITS_CURRENCY_CHANGED: {messageKey:"purchase.gateway.amountChanged", step:"gateway", reread:["gateways"]},
  PAYMENT_GATEWAY_NOT_ACTIVE: { messageKey: "addons.refusal.paymentMethod", step: "gateway", reread: ["gateways"] },
  PAYMENT_GATEWAY_NOT_CONFIGURED: { messageKey: "addons.refusal.paymentMethod", step: "gateway", reread: ["gateways"] },
  PAYMENT_GATEWAY_CURRENCY_UNSUPPORTED: {
    messageKey: "addons.refusal.paymentMethod",
    step: "gateway",
    reread: ["gateways"],
  },
  PAYMENT_GATEWAY_CHANNEL_UNSUPPORTED: { messageKey: "addons.refusal.telegramOnly", step: "gateway", reread: ["gateways"] },
  // The policy is read again, so the page goes behind its «Покупки временно
  // отключены» / «Сервис временно недоступен» screen as soon as the cabinet's
  // copy of the policy says so (the panel can refuse a minute before it does).
  PURCHASES_DISABLED: { messageKey: "addons.refusal.purchasesDisabled", step: "review", reread: ["policy"] },
  SERVICE_RESTRICTED: { messageKey: "addons.refusal.serviceRestricted", step: "review", reread: ["policy"] },
};

function isRefusalCode(value: unknown): value is AddOnPurchaseRefusalCode {
  return (ADD_ON_PURCHASE_REFUSAL_CODES as readonly unknown[]).includes(value);
}

/**
 * The coded refusal behind a failed `purchaseAddOn`, or `null` when the
 * failure is anything else. A 401 is never one: the session is gone, and the
 * transport has already sent the subscriber to sign in.
 */
export function readAddOnPurchaseRefusal(error: unknown): AddOnPurchaseRefusalCode | null {
  if (typeof error !== "object" || error === null) return null;
  const response = (error as { response?: { status?: unknown; data?: unknown } }).response;
  const status = response?.status;
  if (typeof status !== "number" || status < 400 || status > 599 || status === 401) return null;
  const data = response?.data;
  if (typeof data !== "object" || data === null) return null;
  const code = (data as { code?: unknown }).code;
  return isRefusalCode(code) ? code : null;
}

/**
 * The two refusals about a part of a subscription of two parts, worded for a
 * traffic RESET: «в какой части обнулить трафик», where the table above says
 * «к какой части добавить трафик» for a top-up. Same step, same re-read.
 */
const RESET_PART_MESSAGE_KEYS: Readonly<Partial<Record<AddOnPurchaseRefusalCode, string>>> = {
  ADDON_TARGET_PART_REQUIRED: "addons.refusal.resetPartRequired",
  ADDON_TARGET_PART_UNAVAILABLE: "addons.refusal.resetPartUnavailable",
};

/**
 * What the page says about a failed purchase, and where the wizard goes.
 *
 * `addOn` is the add-on that was being bought; it only chooses between the two
 * wordings of a refusal about the part, and may be left out.
 */
export function answerAddOnPurchaseFailure(
  error: unknown,
  addOn?: { readonly type: string } | null,
): AddOnPurchaseFailureAnswer {
  const code = readAddOnPurchaseRefusal(error);
  if (code === null) return GENERIC_ADD_ON_PURCHASE_FAILURE;
  const answer = ANSWERS[code];
  const resetWording = addOn?.type === "RESET_TRAFFIC" ? RESET_PART_MESSAGE_KEYS[code] : undefined;
  return resetWording === undefined ? answer : { ...answer, messageKey: resetWording };
}

/**
 * Why a FREE traffic reset was refused for the part it named, as an i18n key —
 * or `null` for every other outcome, which keeps «Не удалось обнулить трафик».
 *
 * A free reset is not a checkout, so it has no wizard step to return to and
 * only these two refusals to word. The panel may say them either way its reset
 * route answers: as the refused request's `code` (what the cabinet forwards,
 * `readAddOnTargetPartRefusal` on the server), or as the `reason` of an
 * ordinary `{ ok: false }` — so both are read, by the exact code.
 */
export function readFreeResetPartRefusal(outcome: unknown): string | null {
  if (typeof outcome !== "object" || outcome === null) return null;
  const answer = outcome as { readonly ok?: unknown; readonly reason?: unknown };
  const code =
    answer.ok === false && isRefusalCode(answer.reason) ? answer.reason : readAddOnPurchaseRefusal(outcome);
  return code === null ? null : (RESET_PART_MESSAGE_KEYS[code] ?? null);
}
