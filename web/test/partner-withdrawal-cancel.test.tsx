// @vitest-environment jsdom

/**
 * «Отменить заявку» on the partner page — the customer's own way out of a
 * payout they have changed their mind about.
 *
 * ── What was wrong ──────────────────────────────────────────────────────────
 *
 * `WithdrawalStatus.CANCELED` existed in the schema and in both UIs' status
 * lists and NOTHING ever set it. The amount leaves the balance the moment a
 * request is made, so a customer who wanted to back out had to wait for an
 * operator to reject the request — while their money sat unavailable — and no
 * surface anywhere offered the action the status was named for.
 *
 * ── What the panel does now ─────────────────────────────────────────────────
 *
 * `POST /api/internal/user/:ref/partner/withdrawals/:id/cancel` moves a PENDING
 * request to CANCELED and credits the amount back in the same transaction; an
 * approved one is refused. This renders the REAL page over replaced network
 * functions, so the button, its label and the calls it makes are the page's own.
 */

import { notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  getPartnerInfo: vi.fn(),
  getPartnerEarnings: vi.fn(),
  getPartnerWithdrawals: vi.fn(),
  createWithdrawal: vi.fn(),
  cancelWithdrawal: vi.fn(),
  getReferralSummary: vi.fn(),
  createReferralInvite: vi.fn(),
}));

vi.mock("@/lib/api-client", () => api);
vi.mock("react-router", () => ({ useNavigate: () => vi.fn() }));
vi.mock("motion/react", async () => {
  const { createElement } = await import("react");
  const strip = (props: Record<string, unknown>): Record<string, unknown> => {
    const { whileTap, whileHover, initial, animate, exit, transition, layout, ...rest } = props;
    return rest;
  };
  return {
    motion: new Proxy(
      {},
      { get: (_target, tag: string) => (props: Record<string, unknown>) => createElement(tag, strip(props)) },
    ),
    AnimatePresence: ({ children }: { children?: unknown }) => children,
  };
});
vi.mock("@/hooks/use-session", () => ({
  useSession: () => ({ session: { id: "reiwa-id-1" }, isLoading: false, isAuthenticated: true }),
}));
vi.mock("@/lib/branding-provider", () => ({
  useBranding: () => ({ branding: { brandName: "Reiwa" }, botUsername: "reiwa_test_bot" }),
}));
vi.mock("../src/features/referrals/components/invite-link-hero", () => ({ InviteLinkHero: () => null }));
vi.mock("../src/features/partner/components/partner-referrals-list", () => ({ PartnerReferralsList: () => null }));
vi.mock("../src/features/partner/components/partner-advertising-section", () => ({
  PartnerAdvertisingSection: () => null,
}));

import { i18n } from "@/i18n/i18n";
import PartnerPage from "../src/features/partner/partner-page";

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function partnerInfo(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "partner-1",
    isActive: true,
    balance: 50_000,
    totalEarned: 90_000,
    totalWithdrawn: 40_000,
    programAvailable: true,
    balancePaymentEnabled: true,
    balanceCurrency: "RUB",
    balanceHold: null,
    referralPoints: 0,
    createdAt: "2026-08-01T00:00:00.000Z",
    ...over,
  };
}

function withdrawal(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "w-1",
    amount: 15_050,
    status: "PENDING",
    method: "card",
    requisites: "2200 1234 5678 9012",
    adminComment: null,
    processedAt: null,
    createdAt: "2026-09-19T10:00:00.000Z",
    ...over,
  };
}

const tr = (key: string, options?: Record<string, unknown>): string => {
  const text = i18n.t(key, options);
  expect(text, `no translation for ${key}`).not.toBe(key);
  return text;
};

async function settle(): Promise<void> {
  for (let round = 0; round < 8; round += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function waitUntil(condition: () => boolean, what: string): Promise<void> {
  const until = performance.now() + 3_000;
  while (!condition()) {
    if (performance.now() > until) {
      throw new Error(`gave up waiting for ${what}; on screen: ${document.body.textContent}`);
    }
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  }
}

async function mount(): Promise<void> {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  await act(async () => {
    root?.render(
      <QueryClientProvider client={client}>
        <PartnerPage />
      </QueryClientProvider>,
    );
  });
  await settle();
}

function buttons(): HTMLButtonElement[] {
  return [...document.body.querySelectorAll<HTMLButtonElement>("button")];
}

async function click(element: HTMLElement | null | undefined, what: string): Promise<void> {
  if (!element) throw new Error(`no ${what} on screen; it shows: ${document.body.textContent}`);
  await act(async () => {
    element.click();
  });
  await settle();
}

/** The balance sheet is where the money and the requests are. */
async function openBalance(): Promise<void> {
  const card = buttons().find((candidate) =>
    candidate.textContent?.includes(tr("partner.balance")),
  );
  await click(card, "balance card");
}

function cancelButton(): HTMLButtonElement | null {
  return document.body.querySelector<HTMLButtonElement>("[data-testid='partner-withdrawal-cancel']");
}

beforeAll(async () => {
  await i18n.changeLanguage("ru");
});

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  notifyManager.setScheduler(queueMicrotask);
  for (const fn of Object.values(api)) fn.mockReset();
  api.getPartnerInfo.mockResolvedValue(partnerInfo());
  api.getPartnerEarnings.mockResolvedValue({ earnings: [] });
  api.getPartnerWithdrawals.mockResolvedValue({ withdrawals: [withdrawal()] });
  api.getReferralSummary.mockResolvedValue({ referralCode: "reiwa-id-1" });
  api.createReferralInvite.mockResolvedValue({});
});

afterEach(async () => {
  if (root) {
    const mounted = root;
    await act(async () => mounted.unmount());
  }
  container?.remove();
  root = null;
  container = null;
  document.body.innerHTML = "";
});

describe("a withdrawal the customer calls back", () => {
  it("offers «Отменить заявку» on a pending request and names it", async () => {
    await mount();
    await openBalance();

    await waitUntil(() => cancelButton() !== null, "the cancel button");
    expect(cancelButton()?.textContent?.trim()).toBe(tr("partnerWithdraw.history.cancel"));
  });

  it("calls the panel's cancel and refreshes the balance it credits back", async () => {
    api.cancelWithdrawal.mockResolvedValue({ ...withdrawal(), status: "CANCELED" });

    await mount();
    await openBalance();
    await waitUntil(() => cancelButton() !== null, "the cancel button");

    await click(cancelButton()!, "«Отменить заявку»");

    expect(api.cancelWithdrawal).toHaveBeenCalledWith("w-1");
    // The panel credits the amount back, so the balance has to be re-read: a
    // stale one would show money that is no longer held.
    await waitUntil(
      () => api.getPartnerInfo.mock.calls.length >= 2,
      "a balance refresh after the cancel",
    );
    await waitUntil(
      () => api.getPartnerWithdrawals.mock.calls.length >= 2,
      "a withdrawals refresh after the cancel",
    );
  });

  it("offers no cancel on a request that is already paid or rejected", async () => {
    api.getPartnerWithdrawals.mockResolvedValue({
      withdrawals: [withdrawal({ status: "COMPLETED" }), withdrawal({ id: "w-2", status: "REJECTED" })],
    });

    await mount();
    await openBalance();
    await waitUntil(
      () => document.body.textContent?.includes(tr("partnerWithdraw.history.title")) === true,
      "the request list",
    );

    expect(cancelButton()).toBeNull();
  });
});
