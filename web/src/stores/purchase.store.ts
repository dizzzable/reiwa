import { create } from "zustand";
import type { AutopayDelay } from "@/lib/autopay-delay";
import type { AutopayMethod } from "@/lib/autopay-offer";
import type { Plan, PlanDuration, SubscriptionQuote } from "@/types/api";

// No device step: the wizard used to ask «На каком устройстве?» between the
// term and the payment method, and nothing ever read the answer — while the
// question made buyers think a subscription is tied to one device. The store
// lives in memory only (no `persist`), so no saved `device` step can come back.
type PurchaseStep =
  | "plans"
  | "duration"
  | "gateway"
  | "quote"
  | "checkout"
  | "polling";

export type GatewayOption = {
  amountLimits?: import("@/lib/gateway-amount").GatewayLimits;
  id: string;
  label: string;
  icon: string;
  /** The operator's icon for the gateway, where they set one: the review shows it too. */
  iconSvg?: string;
  currency: string;
  /**
   * The gateway's «для автоматического списания» option. Picking it is the
   * customer's consent to save the method for automatic renewals, so
   * `selectGateway` turns it into `savePaymentMethodConsent`.
   */
  autopay?: boolean;
  /**
   * How the customer signs up where the gateway offers two ways (Antilopay:
   * a card, or SBP). Sent with the checkout as `autopayMethod`.
   */
  autopayMethod?: AutopayMethod;
  /**
   * The delay of the first charge the customer was shown on this option (an
   * Antilopay SBP sign-up only): the consent step says it, and the checkout
   * sends it back, so the panel makes the payment with exactly that delay.
   */
  autopayDelay?: AutopayDelay;
};

// Gateways are now fetched dynamically via GET /api/v1/gateways
export const GATEWAY_OPTIONS: GatewayOption[] = [];

interface PurchaseState {
  step: PurchaseStep;
  /** Direction of the last navigation — lets steps avoid auto-advancing
   *  when the user navigated BACK into them (fixes the single-gateway loop). */
  lastNav: "forward" | "back";
  selectedPlan: Plan | null;
  selectedDuration: PlanDuration | null;
  selectedGateway: GatewayOption | null;
  /** Saved card/SBP method for off-session YooKassa charge; null = hosted page. */
  selectedSavedPaymentMethodId: string | null;
  /**
   * Consent to bind a new YooKassa payment method for future autopay.
   * Only relevant for interactive YOOKASSA checkout (no saved method selected);
   * set by picking the «для автоматического списания» option.
   */
  savePaymentMethodConsent: boolean;
  quote: SubscriptionQuote | null;
  paymentId: string | null;
  paymentUrl: string | null;

  // Actions
  selectPlan: (plan: Plan) => void;
  selectDuration: (duration: PlanDuration) => void;
  selectGateway: (gateway: GatewayOption) => void;
  selectSavedPaymentMethod: (methodId: string | null) => void;
  setSavePaymentMethodConsent: (consent: boolean) => void;
  setQuote: (quote: SubscriptionQuote) => void;
  setCheckoutResult: (paymentId: string, paymentUrl: string | null) => void;
  goBack: () => void;
  reset: () => void;
}

const STEP_BACK: Record<PurchaseStep, PurchaseStep | null> = {
  plans: null,
  duration: "plans",
  gateway: "duration",
  quote: "gateway",
  checkout: "quote",
  polling: null,
};

export const usePurchaseStore = create<PurchaseState>((set) => ({
  step: "plans",
  lastNav: "forward",
  selectedPlan: null,
  selectedDuration: null,
  selectedGateway: null,
  selectedSavedPaymentMethodId: null,
  savePaymentMethodConsent: false,
  quote: null,
  paymentId: null,
  paymentUrl: null,

  selectPlan: (plan) => set({ selectedPlan: plan, step: "duration", lastNav: "forward" }),
  selectDuration: (duration) =>
    set({ selectedDuration: duration, step: "gateway", lastNav: "forward" }),
  selectGateway: (gateway) =>
    set({
      selectedGateway: gateway,
      selectedSavedPaymentMethodId: null,
      savePaymentMethodConsent: gateway.autopay === true,
      step: "quote",
      lastNav: "forward",
    }),
  selectSavedPaymentMethod: (methodId) => set({ selectedSavedPaymentMethodId: methodId }),
  setSavePaymentMethodConsent: (consent) => set({ savePaymentMethodConsent: consent }),
  setQuote: (quote) => set({ quote, step: "checkout", lastNav: "forward" }),
  setCheckoutResult: (paymentId, paymentUrl) =>
    set({ paymentId, paymentUrl, step: "polling", lastNav: "forward" }),

  goBack: () =>
    set((state) => {
      const prev = STEP_BACK[state.step];
      if (!prev) return state;
      const reset: Partial<PurchaseState> = { step: prev, lastNav: "back" };
      // Clear the selection made AT the step we are leaving, so re-entering a
      // step (esp. an auto-selecting one) doesn't immediately bounce forward.
      if (state.step === "gateway") {
        reset.selectedGateway = null;
        reset.selectedSavedPaymentMethodId = null;
      }
      if (state.step === "quote") reset.quote = null;
      return { ...state, ...reset };
    }),

  reset: () =>
    set({
      step: "plans",
      lastNav: "forward",
      selectedPlan: null,
      selectedDuration: null,
      selectedGateway: null,
      selectedSavedPaymentMethodId: null,
      savePaymentMethodConsent: false,
      quote: null,
      paymentId: null,
      paymentUrl: null,
    }),
}));
