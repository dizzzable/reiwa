// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { QueryClient, QueryClientProvider, notifyManager, defaultScheduler } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import ManagedActions from "@/features/activity/managed-actions";
import { DEFAULT_HUB, type Branding } from "@/types/branding";
import ActivityPage from "@/features/activity/activity-page";

const api = vi.hoisted(() => ({ getQuests: vi.fn(), getWheel: vi.fn(), getContestIndicators: vi.fn() }));
const state = vi.hoisted(() => ({ emailEnabled: false, restricted: false, branding: {} as Partial<Branding>, tabs: vi.fn() }));
vi.mock("@/hooks/use-session", () => ({ useSession: () => ({ session: { id: "alice" } }) }));
vi.mock("@/lib/api-client/transport", () => ({ apiClient: { get: state.tabs } }));
vi.mock("@/lib/use-access-mode", () => ({ useAccessMode: () => ({ known: true, restricted: state.restricted }) }));
vi.mock("@/lib/api-client", () => api);
vi.mock("@/lib/api-client/quests", () => api);
vi.mock("@/lib/branding-provider", () => ({ useBranding: () => ({ ...state }) }));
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
  state.branding = {};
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
async function render(allowShortcuts = true, path = "/activity") {
  await act(async () => root.render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Path />
        <Routes>
          <Route path="/activity" element={<ActivityPage allowShortcuts={allowShortcuts} />} />
          <Route path="*" element={<div />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  ));
  if (allowShortcuts) expect(client.isFetching()).toBe(0);
}
function action(key: string) {
  return host.querySelector<HTMLButtonElement>('[aria-label="' + key + '"]');
}

async function header(compact = true) {
  await act(async () => root.render(
    <QueryClientProvider client={client}><MemoryRouter>
      <ManagedActions compact={compact} promo={<a key="promo" href="/promo">Code</a>} />
    </MemoryRouter></QueryClientProvider>,
  ));
}

it("does not fetch or expose actions for a restricted account", async () => {
  state.restricted = true;
  await render();
  expect(host.querySelector('a[href="/promo"]')).toBeNull();
  for (const fn of Object.values(api)) expect(fn).not.toHaveBeenCalled();
});

it("uses the only available action directly in auto, even with four configured", async () => {
  state.branding.activityHub = { ...DEFAULT_HUB, mode: 'auto' };
  await header();
  expect(host.querySelector('a[href="/promo"]')).toBeTruthy();
  expect(host.querySelector('.dashboard-activity-link')).toBeNull();
});

it("groups only on compact screens in auto and surfaces the reward", async () => {
  state.branding.activityHub = { ...DEFAULT_HUB, mode: 'auto', titleEn: 'Play' };
  state.branding.headerActions = ['quests', 'promo'];
  api.getQuests.mockResolvedValue({ quests: [{ type: "LINK_EMAIL", claimable: true }] });
  await header();
  expect(action('Play')?.querySelector('[data-ready-reward]')).toBeTruthy();
  await header(false);
  expect(action('Play')).toBeNull();
  expect(action('quests.iconAria')).toBeTruthy();
  expect(api.getQuests).toHaveBeenCalledTimes(1);
  expect(api.getWheel).not.toHaveBeenCalled();
});

it("keeps explicit grouping for one action and hides a completely empty group", async () => {
  state.branding.activityHub = { ...DEFAULT_HUB, mode: 'grouped' };
  state.branding.headerActions = ['promo'];
  await header(false);
  expect(action('activity.title')).toBeTruthy();
  state.branding.headerActions = [];
  await header();
  expect(host.querySelector('button,a')).toBeNull();
  for (const fn of Object.values(api)) expect(fn).not.toHaveBeenCalled();
});

it.each(['transactions', 'notifications'])('routes old %s links to their canonical screen', async tab => {
  await render(false, '/activity?tab=' + tab);
  expect(host.querySelector("output")?.textContent).toBe(tab === 'transactions' ? '/settings/transactions' : '/settings/notifications/feed');
  for (const fn of Object.values(api)) expect(fn).not.toHaveBeenCalled();
});

it('preserves order, rechecks plugin audience and drops revoked or cross-account tabs', async () => {
  const id = 'ada26614-dee5-4db8-aeff-ef8df891254a';
  state.branding.activityHub = { ...DEFAULT_HUB, layout: 'list', plugins: [{ id, position: 0 }] };
  state.branding.headerActions = ['promo'];
  const cards = [{ id, title: { en: 'Quiz' }, icon: 'game' }, { id: 'excluded', title: { en: 'Hidden' } }];
  state.tabs.mockResolvedValue({ data: { accountId: 'alice', cards } });
  await render();
  expect(host.querySelector('[data-layout=list]')?.firstElementChild?.getAttribute('href')).toBe('/extensions/' + id);
  expect(host.textContent).not.toContain('Hidden');
  for (const data of [{ accountId: 'alice', cards: [] }, { accountId: 'bob', cards }]) {
    state.tabs.mockResolvedValue({ data });
    await act(async () => { await client.invalidateQueries({ queryKey: ['extensions', 'tabs'] }); });
    expect(host.textContent).not.toContain('Quiz');
  }
  expect(host.querySelector('[data-feed],[data-transactions]')).toBeNull();
});

it("hides unavailable modules, including disabled email, without losing the promo link", async () => {
  api.getQuests.mockResolvedValue({ quests: [{ type: "LINK_EMAIL", claimable: false }] });
  await render();
  expect(action("quests.iconAria")).toBeNull();
  expect(action("wheel.title")).toBeNull();
  expect(action("events.title")).toBeNull();
  expect(host.querySelector(".rewards-grid a")?.getAttribute("href")).toBe("/promo");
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

it('keeps the only available past draw accessible without a blank compact shortcut', async () => {
  state.branding.activityHub = { ...DEFAULT_HUB, mode: 'auto' };
  state.branding.headerActions = ['contests','wheel'];
  api.getContestIndicators.mockResolvedValue([{ status: 'DRAWN' }]);
  await header();
  expect(action('events.title')).toBeTruthy();
  expect(host.querySelector('.dashboard-activity-link')).toBeNull();
});
