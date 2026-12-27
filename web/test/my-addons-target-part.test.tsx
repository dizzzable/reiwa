// @vitest-environment jsdom
/**
 * «Мои опции» on a subscription of two parts: traffic is bought for ONE part,
 * and the row says which — «+50 ГБ трафика → Обход» — in the operator's own
 * name for it, which comes with the subscription, not with the entitlement.
 *
 * It only ever adds words. A row whose part cannot be named — a subscription
 * of one part, an older panel, a subscription the list no longer holds, a list
 * that did not load — reads exactly as it did before.
 */
import { notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import i18next, { type TFunction } from "i18next";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  getAddOnEntitlements: vi.fn(),
  getAllSubscriptions: vi.fn(),
}));
const translate = vi.hoisted(() => ({
  t: ((key: string) => key) as (key: string, options?: Record<string, unknown>) => string,
}));

vi.mock("@/lib/api-client", () => api);
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => translate.t(key, options),
    i18n: { language: "ru" },
  }),
}));
vi.mock("motion/react", () => ({
  useReducedMotion: () => false,
  motion: {
    div: ({ children, className }: { readonly children?: ReactNode; readonly className?: string }) => (
      <div className={className}>{children}</div>
    ),
  },
}));
vi.mock("@/components/ui/back-button", () => ({ BackButton: () => null }));

import type { UserAddOnEntitlement } from "../src/types/api";
import MyAddOnsPage from "../src/features/settings/my-addons-page";
import { en } from "../src/i18n/en";
import { ru } from "../src/i18n/ru";

function entitlement(
  overrides: Partial<UserAddOnEntitlement> & Pick<UserAddOnEntitlement, "id" | "receiptName">,
): UserAddOnEntitlement {
  return {
    subscriptionId: "sub-two",
    addOnId: "addon-1",
    type: "EXTRA_TRAFFIC",
    valuePerUnit: 50,
    quantity: 1,
    lifetime: "UNTIL_SUBSCRIPTION_END",
    state: "ACTIVE",
    currency: "RUB",
    totalAmount: "99",
    purchasedAt: "2026-11-20T09:30:00.000Z",
    activatedAt: "2026-11-20T09:30:00.000Z",
    expiresAt: null,
    ...overrides,
  };
}

/** A subscription of two parts, as the panel sends it on `/subscriptions/all`. */
const TWO_PARTS = {
  id: "sub-two",
  parts: [
    { key: "primary", label: "Обычные", trafficLimit: null, trafficUsed: 12, limited: false, shownInApp: true },
    { key: "secondary", label: "🛡 Обход", trafficLimit: 50, trafficUsed: 3, limited: false, shownInApp: true },
  ],
};
/** A subscription of the usual kind: no `parts` at all. */
const ONE_PART = { id: "sub-one" };

let ruT: TFunction;
let enT: TFunction;
let root: Root | null = null;
let container: HTMLDivElement | null = null;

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

async function openPage(entitlements: UserAddOnEntitlement[]): Promise<void> {
  api.getAddOnEntitlements.mockResolvedValue({ entitlements, displayTimeZone: null });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 30_000, refetchOnWindowFocus: false } },
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <QueryClientProvider client={queryClient}>
        <MyAddOnsPage />
      </QueryClientProvider>,
    );
  });
  await settle();
  await settle();
}

/** The text of the row that names `receiptName`. */
function row(receiptName: string): string {
  const found = [...(container?.querySelectorAll("div.theme-surface") ?? [])].find((element) =>
    element.textContent?.includes(receiptName),
  );
  expect(found, `a row for ${receiptName}`).toBeDefined();
  return found?.textContent ?? "";
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  notifyManager.setScheduler(queueMicrotask);
  translate.t = (key, options) => ruT(key, options);
  api.getAllSubscriptions.mockResolvedValue({ subscriptions: [TWO_PARTS, ONE_PART] });
});

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("distinguishes an outage from the absence of purchased options", async () => {
  api.getAddOnEntitlements.mockRejectedValueOnce({ response: { status: 503 } });
  await openPage([]);
  expect(container?.textContent).toContain(ru.readFailure.load);
  expect(container?.textContent).not.toContain(ru.addonsHistory.empty);
});

describe("«Мои опции»: the part a bought add-on went to", () => {
  it("names the part beside the traffic, by the operator’s name for it", async () => {
    await openPage([
      entitlement({ id: "e-bypass", receiptName: "Трафик для обхода", targetPart: "secondary" }),
      entitlement({ id: "e-usual", receiptName: "Трафик для обычных", valuePerUnit: 20, targetPart: "primary" }),
    ]);

    expect(row("Трафик для обхода")).toContain("+50 ГБ трафика → 🛡 Обход");
    expect(row("Трафик для обычных")).toContain("+20 ГБ трафика → Обычные");
  });

  it("says nothing about a part where there is none to name", async () => {
    await openPage([
      // A subscription of one part, and a panel that predates the feature.
      entitlement({ id: "e-plain", receiptName: "Как раньше", subscriptionId: "sub-one" }),
      // The part is known, its name is not: the subscription carries no parts…
      entitlement({ id: "e-no-names", receiptName: "Без названий", subscriptionId: "sub-one", targetPart: "secondary" }),
      // …or is no longer in the list at all.
      entitlement({ id: "e-gone", receiptName: "Подписки нет", subscriptionId: "sub-gone", targetPart: "secondary" }),
      // Devices are shared by both parts.
      entitlement({ id: "e-devices", receiptName: "Устройство", type: "EXTRA_DEVICES", valuePerUnit: 1, targetPart: "secondary" }),
      // A value that is neither of the two names.
      entitlement({ id: "e-odd", receiptName: "Странная часть", targetPart: "both" as never }),
    ]);

    for (const name of ["Как раньше", "Без названий", "Подписки нет", "Устройство", "Странная часть"]) {
      expect(row(name), name).not.toContain("→");
    }
    expect(container?.querySelector('[data-testid="entitlement-target-part"]')).toBeNull();
    // The rows themselves are whole.
    expect(row("Как раньше")).toContain("+50 ГБ трафика");
    expect(row("Устройство")).toContain("+1 устройство");
  });

  it("still shows the history when the subscriptions do not load", async () => {
    api.getAllSubscriptions.mockRejectedValue(new Error("Network Error"));

    await openPage([entitlement({ id: "e-bypass", receiptName: "Трафик для обхода", targetPart: "secondary" })]);

    expect(row("Трафик для обхода")).toContain("+50 ГБ трафика");
    expect(row("Трафик для обхода")).not.toContain("→");
  });

  it("reads the same in English", async () => {
    translate.t = (key, options) => enT(key, options);

    await openPage([entitlement({ id: "e-bypass", receiptName: "Bypass traffic", targetPart: "secondary" })]);

    expect(row("Bypass traffic")).toContain("+50 GB traffic → 🛡 Обход");
  });
});
