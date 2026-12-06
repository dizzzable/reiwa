// @vitest-environment jsdom
/**
 * A subscription issued from a plan of two parts — «Обычные» without a limit
 * and «Обход» with 50 GB, say — is one subscription with two Remnawave
 * profiles. There is no «Докупить трафик» button for it: traffic is topped up
 * and reset through «Дополнительные опции», and the add-on has to go to the
 * right PART. This pins what the customer meets, through the real page and the
 * real dictionaries:
 *
 *  - the add-on fits two parts → the confirmation asks which, under the
 *    operator's own names; «Перейти к оплате» waits for the answer, and the
 *    purchase carries it;
 *  - it fits one → the card and the confirmation say where it goes («→ Обход»)
 *    and the purchase carries it, unasked;
 *  - no parts at all — every other subscription, an older panel — and the page
 *    and the request are, key for key, what they were;
 *  - the same three for the free traffic reset, whose dialog is its whole flow;
 *  - the panel's two refusals about the part, in words.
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
  // Not a partner: the page offers no balance beside the gateways.
  getPartnerInfo: vi.fn(async () => null),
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
vi.mock("@/components/subscription/subscription-select-card", () => ({
  SubscriptionSelectCard: () => null,
}));
// The free reset's confirmation, without the portal and the focus trap.
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ open, children }: { readonly open: boolean; readonly children: ReactNode }) =>
    open ? <div data-testid="reset-dialog">{children}</div> : null,
  DialogContent: ({ children }: { readonly children: ReactNode }) => <div>{children}</div>,
  DialogHeader: ({ children }: { readonly children: ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { readonly children: ReactNode }) => <h2>{children}</h2>,
  DialogDescription: ({ children }: { readonly children: ReactNode }) => <p>{children}</p>,
}));

import type { AddOnEligibilityResult, EligibleAddOn } from "../src/lib/api-client/content";
import AddOnsPage from "../src/features/addons/addons-page";
import { en } from "../src/i18n/en";
import { ru } from "../src/i18n/ru";
import { useAddOnStore } from "../src/stores/addons.store";

const GATEWAY = { id: "YOOKASSA", label: "YooKassa", icon: "", currency: "RUB" };
const PARTS: NonNullable<AddOnEligibilityResult["parts"]> = {
  primary: { label: "Обычные", finite: true },
  secondary: { label: "🛡 Обход", finite: true },
};

function addOn(overrides: Partial<EligibleAddOn> & Pick<EligibleAddOn, "id" | "name" | "type">): EligibleAddOn {
  return {
    revision: 4,
    description: null,
    icon: null,
    value: 50,
    lifetime: "UNTIL_SUBSCRIPTION_END",
    eligibility: {
      eligible: true,
      activation: "NOW",
      expiresAt: null,
      dated: false,
      explanationCode: "ELIGIBLE_UNTIL_SUBSCRIPTION_END",
    },
    prices: [{ currency: "RUB", price: "99" }],
    ...overrides,
  };
}

const FREE = { freeUsesPerTerm: 2, freeRemaining: 2, isFree: true };

/** Fits both parts: the customer has to say which. */
const TWO = addOn({ id: "a-two", name: "Трафик на выбор", type: "EXTRA_TRAFFIC", targetParts: ["primary", "secondary"] });
/** Fits one part only — the other has no limit to top up. */
const ONE = addOn({ id: "a-one", name: "Трафик для обхода", type: "EXTRA_TRAFFIC", targetParts: ["secondary"] });
/** A subscription of one part, or a panel that predates the feature. */
const NONE = addOn({ id: "a-none", name: "Трафик как раньше", type: "EXTRA_TRAFFIC" });
const DEVICES = addOn({ id: "a-devices", name: "Ещё устройство", type: "EXTRA_DEVICES", value: 1 });
const PAID_RESET_TWO = addOn({
  id: "a-paid-reset",
  name: "Платный сброс",
  type: "RESET_TRAFFIC",
  freeAllowance: null,
  targetParts: ["primary", "secondary"],
});
const FREE_RESET_TWO = addOn({
  id: "a-reset-two",
  name: "Сброс на выбор",
  type: "RESET_TRAFFIC",
  freeAllowance: FREE,
  targetParts: ["primary", "secondary"],
});
const FREE_RESET_ONE = addOn({
  id: "a-reset-one",
  name: "Сброс обхода",
  type: "RESET_TRAFFIC",
  freeAllowance: FREE,
  targetParts: ["secondary"],
});
const FREE_RESET_NONE = addOn({ id: "a-reset-none", name: "Сброс как раньше", type: "RESET_TRAFFIC", freeAllowance: FREE });

function offer(overrides: Partial<AddOnEligibilityResult> = {}): AddOnEligibilityResult {
  return {
    contractVersion: 2,
    availability: "AVAILABLE",
    target: { subscriptionId: "sub-1", termId: "term-1", planId: "plan-a" },
    addOns: [TWO, ONE, NONE, DEVICES, PAID_RESET_TWO, FREE_RESET_TWO, FREE_RESET_ONE, FREE_RESET_NONE],
    parts: PARTS,
    ...overrides,
  };
}

let ruT: TFunction;
let enT: TFunction;
let root: Root | null = null;
let container: HTMLDivElement | null = null;
let queryClient: QueryClient;

beforeAll(async () => {
  const ruInstance = i18next.createInstance();
  await ruInstance.init({ lng: "ru", resources: { ru: { translation: ru } }, interpolation: { escapeValue: false } });
  ruT = ruInstance.t.bind(ruInstance);
  const enInstance = i18next.createInstance();
  await enInstance.init({ lng: "en", resources: { en: { translation: en } }, interpolation: { escapeValue: false } });
  enT = enInstance.t.bind(enInstance);
});

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  });
}

function mountPage(): void {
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
}

function text(): string {
  return container?.textContent ?? "";
}

function button(label: string, within: ParentNode | null = container): HTMLButtonElement {
  const found = [...(within?.querySelectorAll("button") ?? [])].find((candidate) =>
    candidate.textContent?.includes(label),
  );
  expect(found, `a button «${label}»`).toBeDefined();
  return found as HTMLButtonElement;
}

async function press(target: HTMLElement): Promise<void> {
  act(() => {
    target.click();
  });
  await settle();
}

function radios(within: ParentNode | null = container): HTMLButtonElement[] {
  return [...(within?.querySelectorAll<HTMLButtonElement>('[role="radiogroup"] [role="radio"]') ?? [])];
}

function checked(within: ParentNode | null = container): string[] {
  return radios(within)
    .filter((radio) => radio.getAttribute("aria-checked") === "true")
    .map((radio) => radio.dataset["part"] ?? "");
}

/** Opens the wizard on the list of add-ons of the subscription. */
async function openList(): Promise<void> {
  mountPage();
  act(() => {
    useAddOnStore.setState({ step: "addon", selectedSubscriptionId: "sub-1" });
  });
  await settle();
  await settle();
}

/** Opens the wizard on the confirmation of `selected`, as picking it and a payment method does. */
async function openConfirmation(selected: EligibleAddOn): Promise<void> {
  mountPage();
  act(() => {
    useAddOnStore.getState().selectSubscription("sub-1");
    useAddOnStore.getState().selectAddOn(selected);
    useAddOnStore.getState().selectGateway(GATEWAY);
  });
  await settle();
  await settle();
  expect(text()).toContain(ruT("addons.reviewTitle"));
}

const PAY = "Перейти к оплате";
const ASK_TRAFFIC = "К какой части подписки добавить трафик?";
const ASK_RESET = "В какой части подписки обнулить трафик?";
const HINT = "Выберите часть подписки, чтобы продолжить";

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  notifyManager.setScheduler(queueMicrotask);
  translate.t = (key, options) => ruT(key, options);
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 30_000, refetchOnWindowFocus: false } },
  });
  api.getAllSubscriptions.mockResolvedValue({ subscriptions: [] });
  api.getEnabledGateways.mockResolvedValue([]);
  api.getSubscriptionAddOns.mockResolvedValue(offer());
  api.purchaseAddOn.mockResolvedValue({ paymentId: "pay-1", checkoutUrl: null, amount: "99", currency: "RUB", providerMode: "REDIRECT" });
  api.claimFreeTrafficReset.mockResolvedValue({ ok: true, reason: null });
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

/** The keys the purchase has always carried; a part is the only thing ever added to them. */
const PURCHASE_KEYS = ["addOnId", "expectedAddOnRevision", "gatewayType", "idempotencyKey", "subscriptionId"];

function purchaseSent(): Record<string, unknown> {
  expect(api.purchaseAddOn).toHaveBeenCalledTimes(1);
  return api.purchaseAddOn.mock.calls[0]?.[0] as Record<string, unknown>;
}

describe("the list: an add-on that fits one part says where it goes", () => {
  it("«→ Обход» on the card of the one, nothing on the card with a choice ahead or with no parts", async () => {
    await openList();

    expect(button("Трафик для обхода").textContent).toContain("+50 ГБ трафика → 🛡 Обход");
    expect(button("Сброс обхода").textContent).toContain("→ 🛡 Обход");
    for (const name of ["Трафик на выбор", "Трафик как раньше", "Ещё устройство", "Платный сброс", "Сброс как раньше"]) {
      expect(button(name).textContent, name).not.toContain("→");
    }
    // Nothing is asked on the list: the choice is made where the money is.
    expect(radios()).toHaveLength(0);
  });
});

describe("the confirmation: an add-on that fits two parts", () => {
  it("asks which part under the operator’s names, with neither chosen and the payment waiting", async () => {
    await openConfirmation(TWO);

    expect(text()).toContain(ASK_TRAFFIC);
    expect(radios().map((radio) => [radio.dataset["part"], radio.textContent])).toEqual([
      ["primary", "Обычные"],
      ["secondary", "🛡 Обход"],
    ]);
    expect(checked()).toEqual([]);
    expect(button(PAY).disabled).toBe(true);
    expect(text()).toContain(HINT);

    // The button does nothing while it waits.
    await press(button(PAY));
    expect(useAddOnStore.getState().step).toBe("review");
    expect(api.purchaseAddOn).not.toHaveBeenCalled();
  });

  it.each([
    ["secondary", "🛡 Обход"],
    ["primary", "Обычные"],
  ] as const)("sends the part the customer chose: %s", async (part, label) => {
    await openConfirmation(TWO);

    await press(button(label));

    expect(checked()).toEqual([part]);
    expect(button(PAY).disabled).toBe(false);
    expect(text()).not.toContain(HINT);

    await press(button(PAY));

    expect(purchaseSent()).toEqual({
      addOnId: "a-two",
      subscriptionId: "sub-1",
      gatewayType: "YOOKASSA",
      expectedAddOnRevision: 4,
      idempotencyKey: expect.any(String),
      targetPart: part,
    });
  });

  it("lets the customer change their mind before paying, and sends the last choice", async () => {
    await openConfirmation(TWO);

    await press(button("Обычные"));
    await press(button("🛡 Обход"));
    expect(checked()).toEqual(["secondary"]);
    await press(button(PAY));

    expect(purchaseSent()["targetPart"]).toBe("secondary");
  });

  it("asks about a paid traffic reset in its own words", async () => {
    await openConfirmation(PAID_RESET_TWO);

    expect(text()).toContain(ASK_RESET);
    expect(text()).not.toContain(ASK_TRAFFIC);
    expect(button(PAY).disabled).toBe(true);

    await press(button("Обычные"));
    await press(button(PAY));

    expect(purchaseSent()).toMatchObject({ addOnId: "a-paid-reset", targetPart: "primary" });
  });

  it("names the parts itself when the panel’s names did not arrive, in both languages", async () => {
    api.getSubscriptionAddOns.mockResolvedValue(offer({ parts: undefined }));
    await openConfirmation(TWO);

    expect(radios().map((radio) => radio.textContent)).toEqual(["Основная часть", "Вторая часть"]);
    expect([enT("addons.part.primary"), enT("addons.part.secondary")]).toEqual(["Main part", "Second part"]);
    expect(enT("addons.targetPart.chooseTraffic")).toBe("Which part of the subscription should the traffic be added to?");
    expect(enT("addons.targetPart.chooseReset")).toBe("Which part of the subscription should traffic be reset for?");
    expect(enT("addons.targetPart.chooseHint")).toBe("Choose a part of the subscription to continue");
    expect(enT("addons.targetPart.label")).toBe("Part of the subscription");
  });

  it("forgets the part when another add-on is picked, and never buys without one", async () => {
    await openConfirmation(TWO);
    await press(button("🛡 Обход"));
    expect(useAddOnStore.getState().selectedTargetPart).toBe("secondary");

    act(() => {
      useAddOnStore.getState().selectAddOn(PAID_RESET_TWO);
      useAddOnStore.getState().selectGateway(GATEWAY);
    });
    await settle();
    expect(useAddOnStore.getState().selectedTargetPart).toBeNull();
    expect(checked()).toEqual([]);

    // The checkout step reached some other way than the button: sent back, nothing bought.
    act(() => {
      useAddOnStore.setState({ step: "checkout" });
    });
    await settle();
    expect(api.purchaseAddOn).not.toHaveBeenCalled();
    expect(useAddOnStore.getState().step).toBe("review");
  });
});

describe("the confirmation: an add-on that fits one part", () => {
  it("says where it goes, asks nothing, and sends that part", async () => {
    await openConfirmation(ONE);

    expect(text()).toContain("Часть подписки→ 🛡 Обход");
    expect(radios()).toHaveLength(0);
    expect(text()).not.toContain(ASK_TRAFFIC);
    expect(text()).not.toContain(HINT);
    expect(button(PAY).disabled).toBe(false);

    await press(button(PAY));

    expect(purchaseSent()).toMatchObject({ addOnId: "a-one", targetPart: "secondary" });
  });
});

describe("the confirmation: an add-on with no parts", () => {
  it.each([
    ["a subscription of one part", NONE],
    ["devices, which both parts share", DEVICES],
  ] as const)("is what it always was — %s", async (_name, selected) => {
    await openConfirmation(selected);

    expect(radios()).toHaveLength(0);
    expect(text()).not.toContain("Часть подписки");
    expect(text()).not.toContain("→");
    expect(text()).not.toContain(HINT);
    expect(button(PAY).disabled).toBe(false);

    await press(button(PAY));

    // Key for key the request this page has always sent: no `targetPart` at all.
    expect(Object.keys(purchaseSent()).sort()).toEqual(PURCHASE_KEYS);
  });
});

describe("the free traffic reset: its dialog is the whole flow", () => {
  const RESET = "Обнулить трафик";

  function dialog(): HTMLElement {
    const found = container?.querySelector<HTMLElement>('[data-testid="reset-dialog"]');
    expect(found, "the reset confirmation").toBeTruthy();
    return found as HTMLElement;
  }

  async function openReset(name: string): Promise<void> {
    await openList();
    await press(button(name));
  }

  it("two parts: asks which, waits for the answer, and resets the part chosen", async () => {
    await openReset("Сброс на выбор");

    expect(dialog().textContent).toContain(ASK_RESET);
    expect(radios(dialog()).map((radio) => radio.textContent)).toEqual(["Обычные", "🛡 Обход"]);
    expect(checked(dialog())).toEqual([]);
    expect(button(RESET, dialog()).disabled).toBe(true);
    await press(button(RESET, dialog()));
    expect(api.claimFreeTrafficReset).not.toHaveBeenCalled();

    await press(button("🛡 Обход", dialog()));
    expect(checked(dialog())).toEqual(["secondary"]);
    expect(button(RESET, dialog()).disabled).toBe(false);
    await press(button(RESET, dialog()));

    expect(api.claimFreeTrafficReset.mock.calls).toEqual([["sub-1", "a-reset-two", "secondary"]]);
    expect(toast.success).toHaveBeenCalledWith("Трафик обнулён");
  });

  it("two parts: a part chosen for one reset is not carried into the next dialog", async () => {
    await openReset("Сброс на выбор");
    await press(button("Обычные", dialog()));
    await press(button("Отмена", dialog()));
    expect(container?.querySelector('[data-testid="reset-dialog"]')).toBeNull();

    await press(button("Сброс на выбор"));

    expect(checked(dialog())).toEqual([]);
    expect(button(RESET, dialog()).disabled).toBe(true);
    expect(api.claimFreeTrafficReset).not.toHaveBeenCalled();
  });

  it("one part: says which, asks nothing, and resets it", async () => {
    await openReset("Сброс обхода");

    expect(dialog().textContent).toContain("Часть подписки→ 🛡 Обход");
    expect(radios(dialog())).toHaveLength(0);
    await press(button(RESET, dialog()));

    expect(api.claimFreeTrafficReset.mock.calls).toEqual([["sub-1", "a-reset-one", "secondary"]]);
  });

  it("no parts: the dialog and the call are what they always were", async () => {
    await openReset("Сброс как раньше");

    expect(radios(dialog())).toHaveLength(0);
    expect(dialog().textContent).not.toContain("Часть подписки");
    expect(dialog().textContent).not.toContain("→");
    await press(button(RESET, dialog()));

    // Two arguments, not three with an empty third.
    expect(api.claimFreeTrafficReset.mock.calls).toEqual([["sub-1", "a-reset-none"]]);
  });

  it.each([
    [
      "the panel’s «no» names the missing part",
      { ok: false, reason: "ADDON_TARGET_PART_REQUIRED" },
      "Выберите, в какой части подписки обнулить трафик. Список опций обновлён — выберите опцию ещё раз.",
    ],
    [
      "the panel’s «no» names a part that cannot be reset",
      { ok: false, reason: "ADDON_TARGET_PART_UNAVAILABLE" },
      "В этой части подписки обнулить трафик нельзя. Список опций обновлён — выберите опцию ещё раз.",
    ],
    ["any other «no»", { ok: false, reason: "the free allowance for this term is used up" }, "Не удалось обнулить трафик. Попробуйте ещё раз."],
    ["a «no» without a reason", { ok: false, reason: null }, "Не удалось обнулить трафик. Попробуйте ещё раз."],
  ])("says why it was refused: %s", async (_name, answer, words) => {
    api.claimFreeTrafficReset.mockResolvedValueOnce(answer);
    await openReset("Сброс обхода");

    await press(button(RESET, dialog()));

    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith(words);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it.each([
    [
      "ADDON_TARGET_PART_REQUIRED",
      "Выберите, в какой части подписки обнулить трафик. Список опций обновлён — выберите опцию ещё раз.",
      "Choose which part of the subscription to reset traffic for. The list has been refreshed — choose the add-on again.",
    ],
    [
      "ADDON_TARGET_PART_UNAVAILABLE",
      "В этой части подписки обнулить трафик нельзя. Список опций обновлён — выберите опцию ещё раз.",
      "Traffic cannot be reset for this part of the subscription. The list has been refreshed — choose the add-on again.",
    ],
  ])("says why when the cabinet refuses the request with %s", async (code, words, english) => {
    api.claimFreeTrafficReset.mockRejectedValueOnce(
      Object.assign(new Error("Request failed with status code 400"), {
        isAxiosError: true,
        response: { status: 400, data: { code, message: "fixed sentence" } },
      }),
    );
    await openReset("Сброс обхода");

    await press(button(RESET, dialog()));

    expect(toast.error).toHaveBeenCalledWith(words);
    expect(enT(code === "ADDON_TARGET_PART_REQUIRED" ? "addons.refusal.resetPartRequired" : "addons.refusal.resetPartUnavailable")).toBe(english);
  });

  it("keeps the old words for a failure that names no part", async () => {
    api.claimFreeTrafficReset.mockRejectedValueOnce(
      Object.assign(new Error("Request failed with status code 502"), {
        isAxiosError: true,
        response: { status: 502, data: { message: "Traffic reset unavailable" } },
      }),
    );
    await openReset("Сброс обхода");

    await press(button(RESET, dialog()));

    expect(toast.error).toHaveBeenCalledWith("Не удалось обнулить трафик. Попробуйте ещё раз.");
  });
});

describe("a purchase the panel refuses for its part", () => {
  function refusal(code: string): Error {
    return Object.assign(new Error("Request failed with status code 400"), {
      isAxiosError: true,
      response: { status: 400, data: { code, message: "fixed sentence" } },
    });
  }

  it.each([
    [
      "ADDON_TARGET_PART_REQUIRED",
      TWO,
      "Выберите, к какой части подписки добавить трафик. Список опций обновлён — выберите опцию ещё раз.",
    ],
    ["ADDON_TARGET_PART_UNAVAILABLE", TWO, "Эту часть подписки нельзя пополнить. Список опций обновлён — выберите опцию ещё раз."],
    [
      "ADDON_TARGET_PART_REQUIRED",
      PAID_RESET_TWO,
      "Выберите, в какой части подписки обнулить трафик. Список опций обновлён — выберите опцию ещё раз.",
    ],
    [
      "ADDON_TARGET_PART_UNAVAILABLE",
      PAID_RESET_TWO,
      "В этой части подписки обнулить трафик нельзя. Список опций обновлён — выберите опцию ещё раз.",
    ],
  ] as const)("%s says what to do, in the words of what was being bought, and returns to the list", async (code, selected, words) => {
    api.purchaseAddOn.mockRejectedValueOnce(refusal(code));
    await openConfirmation(selected);
    await press(button("Обычные"));

    await press(button(PAY));
    await settle();

    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith(words);
    // Back to the list, read again: the add-on picked anew carries the parts as they are now.
    expect(useAddOnStore.getState().step).toBe("addon");
    expect(navigate).not.toHaveBeenCalled();
  });
});
