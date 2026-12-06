// @vitest-environment jsdom

/**
 * `/plans?plan=<id>` — the tariff a guest picked on `/tariffs` before signing
 * up or in (D4). Once the subscriber's own list and capacity are known, that
 * plan opens as if pressed; a plan their list does not offer, or a full
 * account, leaves them on the list. The parameter is dropped either way.
 * Mocks as in `plans-page-at-capacity.test.tsx`.
 */

import {
  defaultScheduler,
  notifyManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  getPlans: vi.fn(),
  getActionPolicy: vi.fn(),
  // No trial here, so the purchase creates a subscription (`lib/trial-conversion`).
  getAllSubscriptions: vi.fn(async () => ({ subscriptions: [] })),
  getUpgradeOptions: vi.fn(),
}));

const navigate = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => ({ warning: vi.fn(), success: vi.fn(), error: vi.fn() }));
const selectPlan = vi.hoisted(() => vi.fn());

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    // Echo the key plus its interpolation so a test can tell the detailed
    // message from the generic one without depending on Russian copy.
    t: (key: string, opts?: Record<string, unknown>) =>
      opts ? `${key}:${JSON.stringify(opts)}` : key,
  }),
}));

vi.mock("motion/react", () => ({
  motion: {
    div: ({ children, ...props }: ComponentProps<"div">) => <div {...props}>{children}</div>,
    button: ({ children, ...props }: ComponentProps<"button">) => (
      <button {...props}>{children}</button>
    ),
  },
}));

vi.mock("react-router", () => ({ useNavigate: () => navigate }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/lib/api-client", () => api);
vi.mock("@/stores/purchase.store", () => ({ usePurchaseStore: () => ({ selectPlan }) }));
vi.mock("@/components/ui/back-button", () => ({
  BackButton: () => <button type="button">back</button>,
}));
// The real card drags in WebGL-ish effect layers and branding context; this
// keeps the spec about the page's decision, while staying a real button so the
// tap path below is the one production uses.
vi.mock("../src/features/plans/tariff-card", () => ({
  TariffCard: ({ plan, onClick }: { plan: { id: string; name: string }; onClick: () => void }) => (
    <button type="button" data-testid={`plan-${plan.id}`} onClick={onClick}>
      {plan.name}
    </button>
  ),
}));

import PlansPage from "../src/features/plans/plans-page";

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const PLANS = [
  { id: "p1", name: "Basic", isTrial: false, trialFree: false },
  { id: "p2", name: "Pro", isTrial: false, trialFree: false },
];

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  });
}

function text(): string {
  return container?.textContent ?? "";
}

function render(): void {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  act(() => {
    root?.render(
      <QueryClientProvider client={queryClient}>
        <PlansPage />
      </QueryClientProvider>,
    );
  });
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  // Settle races: React Query registers its notification timer after the one
  // `settle()` opened, both at 0 ms. Microtasks always drain ahead of timers,
  // so this keeps the re-render inside the open act scope under full-suite
  // load. Same reason as `devices-page-load-failure.test.tsx`.
  notifyManager.setScheduler(queueMicrotask);
  api.getPlans.mockReset();
  api.getActionPolicy.mockReset();
  navigate.mockReset();
  selectPlan.mockReset();
  toast.warning.mockReset();
  api.getPlans.mockResolvedValue(PLANS);
});

afterEach(() => {
  notifyManager.setScheduler(defaultScheduler);
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  vi.unstubAllGlobals();
  delete (window as { Telegram?: unknown }).Telegram;
});


function open(search: string): void {
  window.history.replaceState(null, "", "/plans" + search);
  render();
}

describe("PlansPage with a plan a guest picked", () => {
  afterEach(() => {
    window.history.replaceState(null, "", "/");
  });

  it("opens that plan's purchase and drops the parameter", async () => {
    api.getActionPolicy.mockResolvedValue({ limitReached: false, activeSubscriptionCount: 0, maxSubscriptions: 3 });
    open("?plan=p2");
    await settle();
    await settle();
    expect(navigate).toHaveBeenCalledWith("/plans", { replace: true });
    expect(selectPlan).toHaveBeenCalledTimes(1);
    expect(selectPlan.mock.calls[0]?.[0]).toMatchObject({ id: "p2" });
    expect(navigate).toHaveBeenCalledWith("/purchase");
  });

  it("a plan this subscriber is not offered: stays on the list", async () => {
    api.getActionPolicy.mockResolvedValue({ limitReached: false, activeSubscriptionCount: 0, maxSubscriptions: 3 });
    open("?plan=gone");
    await settle();
    await settle();
    expect(selectPlan).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith("/plans", { replace: true });
    expect(text()).toContain("Pro");
  });

  it("a full account: the plan is not opened", async () => {
    api.getActionPolicy.mockResolvedValue({ limitReached: true, activeSubscriptionCount: 3, maxSubscriptions: 3 });
    open("?plan=p2");
    await settle();
    await settle();
    expect(selectPlan).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalledWith("/purchase");
  });

  it("no parameter: nothing is opened", async () => {
    api.getActionPolicy.mockResolvedValue({ limitReached: false, activeSubscriptionCount: 0, maxSubscriptions: 3 });
    open("");
    await settle();
    await settle();
    expect(selectPlan).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });
});
