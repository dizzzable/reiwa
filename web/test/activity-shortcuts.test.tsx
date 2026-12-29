// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router";
import { QueryClient, QueryClientProvider, notifyManager, defaultScheduler } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import ActivityIndicator from "@/features/dashboard/components/activity-indicator";
import ActivityPage from "@/features/activity/activity-page";

const api = vi.hoisted(() => ({ getQuests: vi.fn(), getWheel: vi.fn(), getContestIndicators: vi.fn() }));
const state = vi.hoisted(() => ({ emailEnabled: false, restricted: false }));
vi.mock("@/lib/use-access-mode", () => ({ useAccessMode: () => ({ known: true, restricted: state.restricted }) }));
vi.mock("@/lib/api-client", () => api);
vi.mock("@/lib/api-client/quests", () => api);
vi.mock("@/lib/branding-provider", () => ({ useBranding: () => ({ ...state, branding: {} }) }));
vi.mock("@/features/settings/transactions-page", () => ({ default: () => <div data-transactions /> }));
vi.mock("@/features/settings/notifications-feed-page", () => ({ default: () => <div data-feed /> }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "en" } }),
}));
vi.mock("@/hooks/use-install-prompt", () => ({ useInstallPrompt: () => ({}) }));

let root: Root;
let host: HTMLDivElement;
let client: QueryClient;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  notifyManager.setScheduler(queueMicrotask);
  state.emailEnabled = false;
  state.restricted = false;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  api.getQuests.mockResolvedValue({ quests: [] });
  api.getWheel.mockResolvedValue({ enabled: false });
  api.getContestIndicators.mockResolvedValue([]);
});
afterEach(() => {
  act(() => root.unmount());
  client.clear();
  host.remove();
  vi.unstubAllGlobals();
  notifyManager.setScheduler(defaultScheduler);
  vi.clearAllMocks();
});
function Path() {
  const { pathname, search } = useLocation();
  return <output>{pathname}{search}</output>;
}
async function render(allowShortcuts = true) {
  await act(async () => root.render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/activity"]}>
        <Path />
        <ActivityPage allowShortcuts={allowShortcuts} />
      </MemoryRouter>
    </QueryClientProvider>,
  ));
  if (allowShortcuts) expect(client.isFetching()).toBe(0);
}
function action(key: string) {
  return host.querySelector<HTMLButtonElement>('[aria-label="' + key + '"]');
}

async function renderBadge(actions: ("promo" | "quests" | "wheel" | "contests")[]) {
  await act(async () => root.render(
    <QueryClientProvider client={client}><ActivityIndicator actions={actions} /></QueryClientProvider>,
  ));
  expect(client.isFetching()).toBe(0);
}

it("sends no availability reads without optional actions or when the operator restricts access", async () => {
  await renderBadge([]);
  await renderBadge(["promo"]);
  state.restricted = true;
  await render();
  expect(host.querySelector("a")).toBeNull();
  for (const fn of Object.values(api)) expect(fn).not.toHaveBeenCalled();
});

it("stops at the first positive badge, shares the result with Activity and skips retry on denied reads", async () => {
  api.getQuests.mockResolvedValue({ quests: [{ type: "LINK_EMAIL", claimable: true }] });
  await renderBadge(["quests", "wheel", "contests"]);
  expect(host.querySelector("[data-ready-reward]")).toBeTruthy();
  expect(api.getWheel).not.toHaveBeenCalled();
  expect(api.getContestIndicators).not.toHaveBeenCalled();
  await render();
  expect(api.getQuests).toHaveBeenCalledTimes(1);
});

it("only checks configured rewards and stops on a denied response", async () => {
  api.getWheel.mockRejectedValue({ status: 403 });
  await renderBadge(["wheel", "contests"]);
  expect(host.querySelector("[data-ready-reward]")).toBeNull();
  expect(api.getQuests).not.toHaveBeenCalled();
  expect(api.getWheel).toHaveBeenCalledTimes(1);
  expect(api.getContestIndicators).not.toHaveBeenCalled();
});

it("ignores disabled or finished items and shows an active contest after a negative quest check", async () => {
  api.getContestIndicators.mockResolvedValue([{ status: "ACTIVE", entered: false, closed: null }]);
  await renderBadge(["quests", "wheel", "contests"]);
  expect(host.querySelector("[data-ready-reward]")).toBeTruthy();
  for (const fn of Object.values(api)) expect(fn).toHaveBeenCalledTimes(1);
});

it("keeps limited sessions on the feed and transactions without any promotion requests", async () => {
  await render(false);
  expect(host.querySelector("[data-feed]")).toBeTruthy();
  expect(host.querySelector("a")).toBeNull();
  const tx = Array.from(host.querySelectorAll("button")).find(b => b.textContent === "activity.tabTransactionsLabel");
  await act(async () => tx?.click());
  expect(host.querySelector("[data-transactions]")).toBeTruthy();
  expect(host.querySelector("output")?.textContent).toBe("/activity?tab=transactions");
  for (const fn of Object.values(api)) expect(fn).not.toHaveBeenCalled();
});

it("hides unavailable modules, including disabled email, without losing the promo link", async () => {
  api.getQuests.mockResolvedValue({ quests: [{ type: "LINK_EMAIL", claimable: false }] });
  await render();
  expect(action("quests.iconAria")).toBeNull();
  expect(action("wheel.title")).toBeNull();
  expect(action("events.title")).toBeNull();
  expect(host.querySelector("a")?.getAttribute("href")).toBe("/promo");
});

it("keeps earned rewards and previous results available when enrollment ends", async () => {
  api.getQuests.mockResolvedValue({ quests: [{ type: "LINK_EMAIL", claimable: true }] });
  api.getContestIndicators.mockResolvedValue([{ status: "DRAWN" }]);
  api.getWheel.mockResolvedValue({ enabled: true, canSpin: true });
  await render();
  expect(action("quests.iconAria")?.textContent).toContain("quests.title");
  expect(action("wheel.title")?.textContent).toContain("wheel.title");
  expect(host.querySelectorAll("[data-ready-reward]")).toHaveLength(2);
  await act(async () => action("events.title")?.click());
  expect(host.querySelector("output")?.textContent).toBe("/events");
});

it("shows the linking action again once the operator turns email on", async () => {
  state.emailEnabled = true;
  api.getQuests.mockResolvedValue({ quests: [{ type: "LINK_EMAIL", claimable: false }] });
  await render();
  expect(action("quests.iconAria")).toBeTruthy();
});
