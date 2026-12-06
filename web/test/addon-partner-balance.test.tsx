// @vitest-environment jsdom
/**
 * «Оплатить с партнёрского баланса» on the add-on wizard (D2, wave 3).
 *
 * Through the real page and the real dictionaries:
 *  - an active partner whose balance covers the add-on's price in the
 *    balance's currency is offered the balance beside the gateways — on the
 *    same terms as the upgrade screen (`canPayWithPartnerBalance`);
 *  - not enough on the balance, payments off, another currency, a free
 *    add-on, or no partner at all: no such option, and a single gateway is
 *    still picked by itself;
 *  - paying sends the balance purchase (with a key and the part), never the
 *    gateway checkout, and lands on the dashboard;
 *  - the panel's balance refusals are worded and send the wizard back.
 */
import { notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import i18next, { type TFunction } from "i18next";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  claimFreeTrafficReset: vi.fn(),
  getAllSubscriptions: vi.fn(),
  getEnabledGateways: vi.fn(),
  getSubscriptionAddOns: vi.fn(),
  purchaseAddOn: vi.fn(),
  getPartnerInfo: vi.fn(),
  payAddOnWithPartnerBalance: vi.fn(),
}));
const translate = vi.hoisted(() => ({
  t: ((key: string) => key) as (key: string, options?: Record<string, unknown>) => string,
}));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), warning: vi.fn() }));
const navigate = vi.hoisted(() => vi.fn());

vi.mock("@/lib/api-client", () => api);
vi.mock("react-router", () => ({
  useNavigate: () => navigate,
  useSearchParams: () => [new URLSearchParams(), vi.fn()],
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => translate.t(key, options),
    i18n: { language: "ru" },
  }),
}));
vi.mock("sonner", () => ({ toast }));
vi.mock("motion/react", () => ({
  AnimatePresence: ({ children }: { readonly children: ReactNode }) => <>{children}</>,
  motion: {
    div: ({ children, className }: { readonly children?: ReactNode; readonly className?: string }) => (
      <div className={className}>{children}</div>
    ),
  },
}));
vi.mock("@/lib/use-access-mode", () => ({
  useAccessMode: () => ({ purchasesBlocked: false, restricted: false, isLoading: false }),
}));
vi.mock("@/lib/branding-provider", () => ({ useBranding: () => ({ customIcons: [] }) }));
vi.mock("@/components/ui/back-button", () => ({ BackButton: () => null }));
vi.mock("@/components/subscription/subscription-select-card", () => ({ SubscriptionSelectCard: () => null }));

import type { EligibleAddOn } from "../src/lib/api-client/content";
import AddOnsPage from "../src/features/addons/addons-page";
import { balancePriceFor } from "../src/features/addons/balance-payment";
import { en } from "../src/i18n/en";
import { ru } from "../src/i18n/ru";
import { useAddOnStore } from "../src/stores/addons.store";

const DEVICES: EligibleAddOn = {
  id: "a-devices",
  revision: 4,
  name: "Ещё устройство",
  description: null,
  type: "EXTRA_DEVICES",
  icon: null,
  value: 1,
  lifetime: "UNTIL_SUBSCRIPTION_END",
  eligibility: {
    eligible: true,
    activation: "NOW",
    expiresAt: null,
    dated: false,
    explanationCode: "ELIGIBLE_UNTIL_SUBSCRIPTION_END",
  },
  prices: [
    { currency: "RUB", price: "99" },
    { currency: "USD", price: "1.5" },
  ],
} as EligibleAddOn;

const PARTNER = {
  isActive: true,
  balancePaymentEnabled: true,
  balanceCurrency: "RUB",
  balance: 50_000,
};
const YOOKASSA = { type: "YOOKASSA", currency: "RUB", displayName: null, displayIconSvg: null };

let ruT: TFunction;
let root: Root | null = null;
let container: HTMLDivElement | null = null;
let queryClient: QueryClient;

beforeAll(async () => {
  const ruInstance = i18next.createInstance();
  await ruInstance.init({ lng: "ru", resources: { ru: { translation: ru } }, interpolation: { escapeValue: false } });
  ruT = ruInstance.t.bind(ruInstance);
});

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  });
}

async function openGatewayStep(addOn: EligibleAddOn = DEVICES): Promise<void> {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <QueryClientProvider client={queryClient}>
        <AddOnsPage />
      </QueryClientProvider>,
    );
  });
  act(() => {
    useAddOnStore.getState().selectSubscription("sub-1");
    useAddOnStore.getState().selectAddOn(addOn);
  });
  await settle();
  await settle();
}

function balanceOption(): HTMLButtonElement | null {
  return container?.querySelector<HTMLButtonElement>('[data-testid="addon-pay-with-balance"]') ?? null;
}

function button(label: string): HTMLButtonElement {
  const found = [...(container?.querySelectorAll("button") ?? [])].find((b) => b.textContent?.includes(label));
  expect(found, `a button «${label}»`).toBeDefined();
  return found as HTMLButtonElement;
}

async function press(target: HTMLElement): Promise<void> {
  act(() => {
    target.click();
  });
  await settle();
  await settle();
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  notifyManager.setScheduler(queueMicrotask);
  translate.t = (key, options) => ruT(key, options);
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 30_000, refetchOnWindowFocus: false } },
  });
  api.getAllSubscriptions.mockResolvedValue({ subscriptions: [] });
  api.getEnabledGateways.mockResolvedValue([YOOKASSA]);
  api.getSubscriptionAddOns.mockResolvedValue({ contractVersion: 2, availability: "AVAILABLE", target: null, addOns: [DEVICES] });
  api.getPartnerInfo.mockResolvedValue(PARTNER);
  api.payAddOnWithPartnerBalance.mockResolvedValue({ paymentId: "pay-1", transactionStatus: "COMPLETED" });
});

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  useAddOnStore.getState().reset();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("when the balance is offered (the upgrade screen's rule)", () => {
  it("covers the price in its own currency → offered", () => {
    expect(balancePriceFor(DEVICES, PARTNER)).toEqual({ price: "99", currency: "RUB" });
    expect(balancePriceFor(DEVICES, { ...PARTNER, balanceCurrency: "USD", balance: 150 })).toEqual({ price: "1.5", currency: "USD" });
  });

  it.each([
    ["not enough on the balance", { ...PARTNER, balance: 9_899 }, DEVICES],
    ["balance payments off", { ...PARTNER, balancePaymentEnabled: false }, DEVICES],
    ["not an active partner", { ...PARTNER, isActive: false }, DEVICES],
    ["no price in the balance currency", { ...PARTNER, balanceCurrency: "EUR" }, DEVICES],
    ["no balance currency", { ...PARTNER, balanceCurrency: null }, DEVICES],
    ["a free add-on", PARTNER, { ...DEVICES, prices: [{ currency: "RUB", price: "0" }] }],
  ])("%s → not offered", (_name, partner, addOn) => {
    expect(balancePriceFor(addOn as EligibleAddOn, partner)).toBeNull();
  });

  it("no partner at all → not offered", () => {
    expect(balancePriceFor(DEVICES, null)).toBeNull();
  });
});

describe("the payment method step", () => {
  it("offers «Оплатить с партнёрского баланса» with the price, and does not auto-pick the one gateway", async () => {
    await openGatewayStep();
    const option = balanceOption();
    expect(option).not.toBeNull();
    expect(option?.textContent).toContain("Оплатить с партнёрского баланса");
    expect(option?.textContent).toContain("₽99.00");
    expect(option?.textContent).toContain("На балансе 500.00 RUB");
    expect(useAddOnStore.getState().step).toBe("gateway");
  });

  it("without a balance to offer, the one gateway is picked by itself as before", async () => {
    api.getPartnerInfo.mockResolvedValue(null);
    await openGatewayStep();
    expect(balanceOption()).toBeNull();
    expect(useAddOnStore.getState().step).toBe("review");
    expect(useAddOnStore.getState().selectedGateway?.id).toBe("YOOKASSA");
  });

  it("on a recovery hold the option is shown without a press, with the notice", async () => {
    api.getPartnerInfo.mockResolvedValue({
      ...PARTNER,
      balanceHold: { until: new Date(Date.now() + 86_400_000).toISOString(), timezone: "Europe/Moscow" },
    });
    await openGatewayStep();
    expect(balanceOption()?.disabled).toBe(true);
  });
});

describe("paying from the balance", () => {
  it("sends the balance purchase with a key — never the gateway checkout — and lands on the dashboard", async () => {
    await openGatewayStep();
    await press(balanceOption()!);
    expect(useAddOnStore.getState().step).toBe("review");
    await press(button(ruT("addons.confirmBalance")));

    expect(api.purchaseAddOn).not.toHaveBeenCalled();
    expect(api.payAddOnWithPartnerBalance).toHaveBeenCalledTimes(1);
    const sent = api.payAddOnWithPartnerBalance.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(sent).toMatchObject({ addOnId: "a-devices", subscriptionId: "sub-1", expectedAddOnRevision: 4 });
    expect(typeof sent["idempotencyKey"]).toBe("string");
    expect(toast.success).toHaveBeenCalledWith(ruT("addons.balancePaid"));
    expect(navigate).toHaveBeenCalledWith("/dashboard", { replace: true });
  });

  it.each([
    ["INSUFFICIENT_PARTNER_BALANCE", "addons.refusal.balanceInsufficient", "gateway"],
    ["PARTNER_BALANCE_DISABLED", "addons.refusal.balanceUnavailable", "gateway"],
    ["PARTNER_BALANCE_PAYMENT_IN_PROGRESS", "addons.refusal.balanceInProgress", "review"],
    ["ADDON_NOT_DELIVERABLE", "addons.refusal.notDeliverable", "addon"],
    ["ADDON_REVISION_CONFLICT", "addons.refusal.changed", "addon"],
  ])("%s → its words, and the wizard goes back to %s", async (code, key, step) => {
    api.payAddOnWithPartnerBalance.mockRejectedValue({ response: { status: 409, data: { code } } });
    await openGatewayStep();
    await press(balanceOption()!);
    await press(button(ruT("addons.confirmBalance")));
    expect(toast.error).toHaveBeenCalledWith(ruT(key));
    expect(useAddOnStore.getState().step).toBe(step === "gateway" ? "gateway" : step);
  });
});

describe("the dictionaries", () => {
  it("say every new line in Russian and in English", () => {
    const keys = ["payWithBalance", "balanceAvailable", "confirmBalance", "balancePaid"] as const;
    const refusals = ["balanceInsufficient", "balanceUnavailable", "balanceInProgress", "notDeliverable"] as const;
    const ruAddons = (ru as unknown as { addons: Record<string, unknown> & { refusal: Record<string, unknown> } }).addons;
    const enAddons = (en as unknown as { addons: Record<string, unknown> & { refusal: Record<string, unknown> } }).addons;
    for (const key of keys) {
      expect(typeof ruAddons[key], key).toBe("string");
      expect(typeof enAddons[key], key).toBe("string");
    }
    for (const key of refusals) {
      expect(typeof ruAddons.refusal[key], key).toBe("string");
      expect(typeof enAddons.refusal[key], key).toBe("string");
    }
  });
});
