// @vitest-environment jsdom

/**
 * Cashera's «по СБП, для автоматического списания».
 *
 * Cashera runs the subscription itself (`sbp_recurring`): a paid charge repeats
 * the first one, and the payer confirms it on Cashera's own `confirmation_url`.
 * So the cabinet offers the option only on Cashera's terms (a term up to 31 days
 * or one to three years; roubles without kopecks, no one-time promo), says
 * «по СБП» beside it, and sends the consent that makes a subscription instead
 * of a one-off payment — no method, which only Antilopay takes.
 *
 * The real page, the api mocked at the client module, as the Antilopay spec.
 */

import { notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  createCheckout: vi.fn(),
  createUpgradeCheckout: vi.fn(),
  createRenewalCheckout: vi.fn(),
  getActionPolicy: vi.fn(),
  getQuote: vi.fn(),
  getEnabledGateways: vi.fn(),
  getPaymentMethods: vi.fn(),
  activatePromocode: vi.fn(),
  getPartnerInfo: vi.fn(),
  payWithPartnerBalance: vi.fn(),
  getAllSubscriptions: vi.fn(),
  getRenewalOptions: vi.fn(),
  getSubscriptionAddOns: vi.fn(),
  getAddOnEntitlements: vi.fn(),
  getPlans: vi.fn(),
}));
const navigate = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), warning: vi.fn() }));

vi.mock("@/lib/api-client", () => api);
vi.mock("react-router", () => ({ useNavigate: () => navigate }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "ru" } }),
}));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/lib/use-access-mode", () => ({
  useAccessMode: () => ({ purchasesBlocked: false, restricted: false, isLoading: false }),
  useRenewalAddOnsEnabled: () => false,
}));

import PurchasePage from "../src/features/purchase/purchase-page";
import { usePurchaseStore } from "../src/stores/purchase.store";
import { readPendingCheckout } from "../src/lib/pending-checkout";

const PAY = "purchase.quote.pay";
const CAPTION = "purchase.gateway.autopayCaption";
const SBP_CAPTION = "purchase.gateway.autopayCaptionSbp";
const SBP_HINT = "purchase.quote.autopayProviderHint";

// As the panel lists it: `autopay` is true only once the operator approved
// Cashera's repeat charges AND the cabinet declared `web.cashera-autopay`.
const CASHERA_WIRE = {
  type: "CASHERA",
  displayName: "Cashera",
  currency: "RUB",
  isActive: true,
  autopay: true,
};
const PRICED = {
  planId: "plan-p",
  planName: "Plan P",
  durationDays: 30,
  currency: "RUB",
  basePrice: 299,
  finalPrice: 299,
  discountPercent: 0,
  gatewayType: "CASHERA",
};
/** What the panel gives as `checkoutUrl` for a sign-up: Cashera's `confirmation_url`. */
const CONFIRMATION_URL = "https://pay.cashera.cash/subscriptions/confirm/abc123";

let root: Root | null = null;
let container: HTMLDivElement | null = null;
let queryClient: QueryClient;

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  });
}

function text(): string {
  return container?.textContent ?? "";
}

async function waitUntil(condition: () => boolean, timeoutMs = 3_000): Promise<void> {
  const until = performance.now() + timeoutMs;
  while (!condition()) {
    if (performance.now() > until) throw new Error(`gave up waiting; the screen shows: ${text()}`);
    await act(async () => {
      await new Promise<void>((resolve) => setTimeout(resolve, 10));
    });
  }
}

function buttons(): HTMLButtonElement[] {
  return [...(container?.querySelectorAll("button") ?? [])];
}

/** The Cashera row with exactly `caption` in it (the bare caption is a prefix of the SBP one). */
function option(caption: string): HTMLButtonElement | undefined {
  return buttons().find(
    (candidate) =>
      candidate.textContent?.includes("Cashera") === true &&
      candidate.textContent.includes(caption) &&
      (caption !== CAPTION || !candidate.textContent.includes(SBP_CAPTION)),
  );
}

async function tap(target: HTMLButtonElement | undefined, what: string): Promise<void> {
  if (!target) throw new Error(`no ${what} on screen; it shows: ${text()}`);
  act(() => target.click());
  await settle();
}

async function mountPurchaseGateway(input: { days?: number; price?: Record<string, unknown> } = {}): Promise<void> {
  usePurchaseStore.setState({
    step: "gateway",
    lastNav: "forward",
    selectedPlan: { id: "plan-p", name: "Plan P", type: "BOTH", durations: [], isTrial: false } as never,
    selectedDuration: {
      id: "d-30",
      days: input.days ?? 30,
      prices: [{ currency: "RUB", price: "299", gatewayType: "CASHERA", discountSource: "NONE", ...input.price }],
    } as never,
    selectedGateway: null,
    selectedSavedPaymentMethodId: null,
    savePaymentMethodConsent: false,
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <QueryClientProvider client={queryClient}>
        <PurchasePage />
      </QueryClientProvider>,
    );
  });
  await waitUntil(() => text().includes("Cashera"));
  await settle();
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  notifyManager.setScheduler(queueMicrotask);
  window.sessionStorage.clear();
  queryClient = new QueryClient({
    defaultOptions: {
      queries: { staleTime: 30_000, retry: false, refetchOnWindowFocus: false },
      mutations: { retry: false },
    },
  });
  api.getActionPolicy.mockResolvedValue({
    canBuy: true,
    canRenew: true,
    canUpgrade: true,
    canTrial: false,
    activeSubscriptionCount: 0,
    maxSubscriptions: 3,
    limitReached: false,
  });
  api.getQuote.mockResolvedValue(PRICED);
  api.getEnabledGateways.mockResolvedValue([CASHERA_WIRE]);
  api.getPaymentMethods.mockResolvedValue({ methods: [] });
  api.getPartnerInfo.mockResolvedValue(null);
  api.getAllSubscriptions.mockResolvedValue({ subscriptions: [] });
  api.createCheckout.mockResolvedValue({ paymentId: "pay-new", checkoutUrl: CONFIRMATION_URL });
  api.getPlans.mockResolvedValue([]);
});

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  usePurchaseStore.getState().reset();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("the purchase page offers Cashera's automatic charging over SBP", () => {
  it("shows the ordinary payment and one «по СБП, для автоматического списания» row, and no method-less one", async () => {
    await mountPurchaseGateway();

    expect(option(SBP_CAPTION), "the SBP option").toBeDefined();
    expect(option(CAPTION), "a second, method-less option").toBeUndefined();
    expect(
      buttons().some((candidate) => candidate.textContent?.includes("Cashera") && candidate.textContent.includes("RUB")),
      "the ordinary payment",
    ).toBe(true);
  });

  it.each([
    ["a term Cashera has no period for: a quarter", { days: 90 }],
    ["a one-time promo price", { price: { discountSource: "PURCHASE" } }],
    ["a price with kopecks", { price: { price: "299.90" } }],
    ["a price in another currency", { price: { currency: "USD" } }],
  ])("offers it for no %s", async (_name, input) => {
    await mountPurchaseGateway(input);

    expect(option(SBP_CAPTION)).toBeUndefined();
  });

  it("offers nothing while the operator has not approved Cashera's repeat charges", async () => {
    api.getEnabledGateways.mockResolvedValue([{ ...CASHERA_WIRE, autopay: false }]);

    await mountPurchaseGateway();

    expect(option(SBP_CAPTION)).toBeUndefined();
  });

  it("sends the consent, no method, and hands Cashera's confirmation_url to the redirect", async () => {
    await mountPurchaseGateway();

    await tap(option(SBP_CAPTION), "SBP option");
    await waitUntil(() => buttons().some((candidate) => candidate.textContent?.trim() === PAY));
    expect(usePurchaseStore.getState().savePaymentMethodConsent).toBe(true);
    expect(usePurchaseStore.getState().selectedGateway?.autopayMethod, "only Antilopay takes a method").toBeUndefined();
    expect(text()).toContain(SBP_HINT);

    await tap(buttons().find((candidate) => candidate.textContent?.trim() === PAY), "Pay");
    await waitUntil(() => navigate.mock.calls.length > 0);

    expect(api.createCheckout).toHaveBeenCalledTimes(1);
    const call = api.createCheckout.mock.calls[0]!;
    expect(call.slice(0, 3)).toEqual(["plan-p", 30, "CASHERA"]);
    expect(call[5], "the consent that makes it a subscription").toBe(true);
    expect(call[7], "no autopayMethod for a gateway that takes none").toBeUndefined();
    // The panel answers a sign-up with its confirmation_url as `checkoutUrl`;
    // the page hands exactly that to the redirect (and to the manual button).
    expect(readPendingCheckout("pay-new")).toBe(CONFIRMATION_URL);
    expect(navigate.mock.calls[0]?.[0]).toContain("payment-return?paymentId=pay-new");
  }, 10_000);
});
