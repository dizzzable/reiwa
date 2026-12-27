/**
 * Payments namespace — gateways, checkout (purchase / renew / upgrade),
 * status polling.
 *
 * `createCheckout` / `createRenewCheckout` / `createUpgradeCheckout`
 * all hit `/payments/checkout`; the differentiator is `purchaseType`
 * + `renewSubscriptionId`. Three exports keep the call sites readable
 * without a magic-string parameter.
 */
import { apiClient } from "./transport.js";
import { getClientSource } from "@/lib/client-source";
import type { AutopayMethod } from "@/lib/autopay-offer";
import type { AutopayTail } from "@/lib/autopay-delay";
import type { CheckoutResult, PaymentPurchaseType, PaymentStatus } from "@/types/api";

export type CreationPurchaseType = Extract<PaymentPurchaseType, "NEW" | "ADDITIONAL">;

export interface GatewayOption {
  amountLimits?: import("@/lib/gateway-amount").GatewayLimits;
  type: string;
  /**
   * The operator's name for the gateway («Карта или СБП»), the line under it in
   * place of the currency code, and their SVG icon — «Как шлюз видят клиенты»,
   * panel 0.9.7.78+. Each is absent where the operator set none; the SVG is
   * shown only as an image (`lib/gateway-display.ts`).
   */
  displayName?: string | null;
  displayDescription?: string | null;
  displayIconSvg?: string | null;
  currency: string;
  isActive: boolean;
  /**
   * The operator confirmed the provider approved repeat charges, and the panel
   * can run them: the picker offers a second, «для автоматического списания»,
   * option. Absent from panels older than 0.9.7.62.
   */
  autopay?: boolean;
  /**
   * On a gateway whose operator approves methods one by one (Antilopay: a card
   * and SBP), the approved ones: the picker offers one «для автоматического
   * списания» option per method listed, and `autopay` is false there. Absent
   * from panels older than the list, which offer none.
   */
  autopayMethods?: AutopayMethod[];
  /**
   * Antilopay's delay of the first SBP charge this customer may still use
   * (`lib/autopay-delay.ts`), as the panel lists it: unread, so a malformed one
   * is none. Absent from a panel older than the delay, and for a customer who
   * used it.
   */
  autopayDelay?: unknown;
}

/**
 * The method, and the delay the customer was shown beside it, as the checkout
 * body carries them. The delay only when the panel's own list offered one: a
 * panel older than the delay would refuse the fields, and it never offered one.
 */
function autopayFields(autopay: AutopayTail): Record<string, unknown> {
  const [autopayMethod, delay] = autopay;
  return {
    ...(autopayMethod === undefined ? {} : { autopayMethod }),
    ...(delay === undefined ? {} : { autopayDelayCount: delay.count, autopayDelayUnit: delay.unit }),
  };
}

export const getEnabledGateways = () =>
  apiClient.get<GatewayOption[]>("/gateways").then((r) => r.data);

// No `deviceType` in any checkout body. The purchase wizard used to ask for a
// device and send it; nothing read it, and the question suggested a
// subscription is tied to one device. The cabinet's route still accepts the
// field, for SPA bundles cached before its removal.
export const createCheckout = (
  planId: string | number,
  durationDays: number,
  gatewayType: string,
  savedPaymentMethodId?: string | null,
  savePaymentMethod?: boolean,
  savePaymentMethodConsent?: boolean,
  purchaseType: CreationPurchaseType = "NEW",
  ...autopay: AutopayTail
) =>
  apiClient
    .post<CheckoutResult>("/payments/checkout", {
      planId,
      durationDays,
      gatewayType,
      purchaseType,
      source: getClientSource(),
      ...(typeof savedPaymentMethodId === "string" && savedPaymentMethodId.length > 0
        ? { savedPaymentMethodId }
        : {}),
      ...(typeof savePaymentMethod === "boolean" ? { savePaymentMethod } : {}),
      ...(typeof savePaymentMethodConsent === "boolean"
        ? { savePaymentMethodConsent }
        : {}),
      ...autopayFields(autopay),
    })
    .then((r) => r.data);

export const createRenewCheckout = (
  planId: string | number,
  durationDays: number,
  gatewayType: string,
  subscriptionId: number | string,
  savedPaymentMethodId?: string | null,
  savePaymentMethod?: boolean,
  savePaymentMethodConsent?: boolean,
) =>
  apiClient
    .post<CheckoutResult>("/payments/checkout", {
      planId,
      durationDays,
      gatewayType,
      purchaseType: "RENEW",
      subscriptionId,
      source: getClientSource(),
      ...(typeof savedPaymentMethodId === "string" && savedPaymentMethodId.length > 0
        ? { savedPaymentMethodId }
        : {}),
      ...(typeof savePaymentMethod === "boolean" ? { savePaymentMethod } : {}),
      ...(typeof savePaymentMethodConsent === "boolean"
        ? { savePaymentMethodConsent }
        : {}),
    })
    .then((r) => r.data);

export const createUpgradeCheckout = (
  planId: string | number,
  durationDays: number,
  gatewayType: string,
  subscriptionId: number | string,
  savedPaymentMethodId?: string | null,
  savePaymentMethod?: boolean,
  savePaymentMethodConsent?: boolean,
  ...autopay: AutopayTail
) =>
  apiClient
    .post<CheckoutResult>("/payments/checkout", {
      planId,
      durationDays,
      gatewayType,
      purchaseType: "UPGRADE",
      subscriptionId,
      source: getClientSource(),
      ...(typeof savedPaymentMethodId === "string" && savedPaymentMethodId.length > 0
        ? { savedPaymentMethodId }
        : {}),
      ...(typeof savePaymentMethod === "boolean" ? { savePaymentMethod } : {}),
      ...(typeof savePaymentMethodConsent === "boolean"
        ? { savePaymentMethodConsent }
        : {}),
      ...autopayFields(autopay),
    })
    .then((r) => r.data);

export const getPaymentStatus = (paymentId: string) =>
  apiClient
    .get<PaymentStatus>(`/payments/${encodeURIComponent(paymentId)}`)
    .then((r) => r.data);

/**
 * Give up on an unpaid checkout.
 *
 * Not a refund — no money has moved and none comes back. This exists because a
 * paid-trial draft holds the buyer's trial reservation, and the quota counts a
 * reservation as spent; cancelling frees it immediately instead of after the
 * expiry sweep.
 *
 * Rejects with 409 once the draft exists at the payment provider: the invoice
 * there stays payable and no gateway offers a cancel, so freeing the quota
 * while it lives would let one buyer collect several trials.
 */
export const abandonCheckout = (paymentId: string) =>
  apiClient
    .post<{ abandoned: boolean; status: PaymentStatus["status"] }>(
      `/payments/${encodeURIComponent(paymentId)}/abandon`,
    )
    .then((r) => r.data);

/**
 * Combined multi-subscription renewal: one provider checkout for the summed
 * total. Each id renews on its original plan and duration server-side. The
 * `source` hint preserves the post-payment redirect surface (Mini App vs web).
 */
export const createRenewalCheckout = (
  subscriptionIds: (string | number)[],
  gatewayType: string,
  expectedQuote: { amount: string; currency: string },
  durations?: { subscriptionId: string; days: number }[],
  plans?: { subscriptionId: string; planId: string }[],
  idempotencyKey?: string,
  savedPaymentMethodId?: string | null,
  savePaymentMethod?: boolean,
  savePaymentMethodConsent?: boolean,
  ...autopay: AutopayTail
) =>
  apiClient
    .post<CheckoutResult>("/payments/renewal-checkout", {
      subscriptionIds,
      gatewayType,
      expectedAmount: expectedQuote.amount,
      expectedCurrency: expectedQuote.currency,
      source: getClientSource(),
      ...(durations && durations.length > 0 ? { durations } : {}),
      ...(plans && plans.length > 0 ? { plans } : {}),
      ...(idempotencyKey ? { idempotencyKey } : {}),
      ...(typeof savedPaymentMethodId === "string" && savedPaymentMethodId.length > 0
        ? { savedPaymentMethodId }
        : {}),
      ...(typeof savePaymentMethod === "boolean" ? { savePaymentMethod } : {}),
      ...(typeof savePaymentMethodConsent === "boolean"
        ? { savePaymentMethodConsent }
        : {}),
      ...autopayFields(autopay),
    })
    .then((r) => r.data);
