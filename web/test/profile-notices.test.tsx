// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useSearchParams } from "react-router";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

import { Placements } from '@/features/extensions/placements';
import { getPlacementNotices } from '@/lib/api-client/profile';
import { ProfileNotices } from "@/features/settings/profile-notices";
import { apiClient } from "@/lib/api-client/transport";

const locale = vi.hoisted(() => ({ language: "ru" }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: locale }),
}));

afterEach(() => {
  locale.language = "ru";
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("renders plain localized text, drops offline data, and removes the card on the next poll", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  const label = { ru: "Уровень", en: "Tier" };
  const card = {
    blocks: [
      { type: "metric", label, value: { ru: "Золото", en: "Gold" } },
      { type: "progress", label, percent: 65 },
      { type: "list", items: [{ ru: "Помощь", en: "Help" }] },
      { type: "details", label, body: { ru: "Условия", en: "Terms" } },
    ],
    id: "a", component: "notice", tone: "info",
    title: { ru: "Поддержка", en: "Support" },
    message: { ru: "<b>Открыто</b>", en: "Open" },
  };
  const get = vi.spyOn(apiClient, "get").mockResolvedValue({
    data: [card, { ...card, id: "b", blocks: [{ type: "progress", label, percent: 101 }] }],
  });
  const client = new QueryClient();
  const container = document.createElement("div");
  const root = createRoot(container);
  const render = () => act(async () => {
    root.render(<QueryClientProvider client={client}><ProfileNotices /></QueryClientProvider>);
  });
  const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  try {
    await render();
    await tick(5);
    expect(container.querySelector("p")?.textContent).toBe("<b>Открыто</b>");
    expect(container.querySelectorAll("article")).toHaveLength(1);
    expect(container.querySelector("dd")?.textContent).toBe("Золото");
    expect(container.querySelector("[role=progressbar]")?.getAttribute("aria-valuenow")).toBe("65");
    expect(container.querySelector("b")).toBeNull();
    locale.language = "en";
    await render();
    expect(container.querySelector("p")?.textContent).toBe("Open");
    expect(container.querySelector("li")?.textContent).toBe("Help");
    const details = container.querySelector("details")!;
    expect(details.open).toBe(false);
    details.querySelector("summary")!.click();
    expect(details.open).toBe(true);
    expect(details.querySelector("p")?.textContent).toBe("Terms");
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    act(() => { window.dispatchEvent(new Event("offline")); });
    expect(container.childElementCount).toBe(0);
    await tick(30_000);
    expect(get).toHaveBeenCalledTimes(1);
    online.mockReturnValue(true);
    act(() => { window.dispatchEvent(new Event("online")); });
    await tick(10);
    expect(container.querySelector("p")?.textContent).toBe("Open");
    get.mockResolvedValue({ data: [] });
    await tick(30_010);
    expect(container.childElementCount).toBe(0);
  } finally {
    act(() => root.unmount());
    client.clear();
  }
});

it("opens a local extension page, handles denied clipboard access and drops revoked content", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  const writeText = vi.fn().mockRejectedValueOnce(new Error("denied")).mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { onLine: true, clipboard: { writeText } });
  const title = { ru: "Клуб", en: "Club" };
  const page = { label: title, title, message: title, code: "SUMMIT-DEMO" };
  const card = { id: "demo", component: "notice", tone: "info", title, message: title, page };
  const get = vi.spyOn(apiClient, "get").mockResolvedValue({ data: [
    card, { ...card, id: "bad", page: { ...page, image: { png: "url", alt: title } } },
  ] });
  const client = new QueryClient();
  const container = document.createElement("div");
  const root = createRoot(container);
  function Route() {
    const [params] = useSearchParams();
    const id = params.get("extensionPage");
    return id === null ? <ProfileNotices /> : <ProfileNotices pageId={id} />;
  }
  const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  try {
    await act(async () => {
      root.render(<MemoryRouter initialEntries={["/settings"]}><QueryClientProvider client={client}>
        <Route />
      </QueryClientProvider></MemoryRouter>);
    });
    await tick(10);
    expect(container.querySelectorAll("article")).toHaveLength(1);
    expect(container.querySelector("a")?.getAttribute("href")).toBe("/settings?extensionPage=demo");
    await act(async () => container.querySelector("a")!.click());
    await tick(10);
    expect(container.querySelector("h1")?.textContent).toBe("Клуб");
    expect(writeText).not.toHaveBeenCalled();
    await act(async () => container.querySelector("button")!.click());
    expect(container.textContent).toContain("settings.extensionPage.failed");
    await act(async () => container.querySelector("button")!.click());
    expect(writeText).toHaveBeenLastCalledWith(page.code);
    expect(container.textContent).toContain("settings.extensionPage.copied");
    get.mockResolvedValue({ data: [] });
    await tick(30_010);
    expect(container.textContent).not.toContain(page.code);
    expect(container.textContent).toContain("settings.extensionPage.unavailable");
    expect(container.querySelector("a")?.getAttribute("href")).toBe("/settings");
  } finally {
    act(() => root.unmount());
    client.clear();
  }
});

it("keeps personal progress scoped to the current account and active installation", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  const title = { ru: "Клуб", en: "Club" };
  const pointsGoal = { target: 500, below: { ru: "Собирайте", en: "Keep going" }, reached: { ru: "Успех", en: "Success" } };
  const card = { id: "club", component: "notice", tone: "info", title, message: title, pointsGoal };
  let response = { accountId: "a", points: 125, ids: ["club"] };
  const get = vi.spyOn(apiClient, "get").mockImplementation(async path => ({
    data: path === "/me/extension-cards" ? [card, { ...card, id: "bad", pointsGoal: null }] : response,
  }) as never);
  const client = new QueryClient();
  const container = document.createElement("div");
  const root = createRoot(container);
  const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  const session = (id: string | null) => client.setQueryData(["session"], id ? { id } : null);
  const progress = () => container.querySelector("[role=progressbar]")?.getAttribute("aria-valuenow");
  try {
    session("a");
    await act(async () => root.render(<QueryClientProvider client={client}><ProfileNotices /></QueryClientProvider>));
    await tick(10);
    await tick(10);
    expect(container.querySelectorAll("article")).toHaveLength(1);
    expect(container.textContent).toContain("125 / 500");
    expect(container.textContent).toContain("Собирайте");
    expect(progress()).toBe("25");
    act(() => { session("b"); });
    await tick(10);
    await tick(10);
    expect(container.textContent).not.toContain("125");
    expect(progress()).toBeUndefined();
    response = { accountId: "b", points: 500, ids: ["club"] };
    await tick(30_010);
    expect(progress()).toBe("100");
    expect(container.textContent).toContain("Успех");
    response = { ...response, points: 751 };
    await tick(30_010);
    expect(progress()).toBe("100");
    expect(container.textContent).toContain("751 / 500");
    response = { ...response, ids: ["other"] };
    await tick(30_010);
    expect(progress()).toBeUndefined();
    response = { ...response, ids: ["club"], points: 0 };
    await tick(30_010);
    expect(progress()).toBe("0");
    act(() => { session(null); });
    await tick(10);
    expect(progress()).toBeUndefined();
    expect(get).toHaveBeenCalledWith("/me/extension-points", expect.objectContaining({ timeout: 5000 }));
  } finally {
    act(() => root.unmount());
    client.clear();
  }
});

it("opens only available host actions and never performs a transaction on navigation", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  const title = { ru: "Клуб", en: "Club" };
  const page = { label: title, title, message: title };
  const card = { id: "club", component: "notice", tone: "info", title, message: title, page,
    actions: ["plans", "quests", "exchange"] };
  const quest = { id: "one", type: "CUSTOM", title, description: title, rewardType: "POINTS",
    rewardAmount: 100, iconRef: "star", claimable: true };
  const replies: Record<string, unknown> = {
    "/me/extension-cards": [card, { ...card, id: "bad", actions: ["redirect"] },
      { ...card, id: "duplicate", actions: ["quests", "quests"] }],
    "/quests": { pointsBalance: 777, quests: [quest] },
    "/referrals/exchange/options": { exchangeEnabled: true, types: [{ enabled: true, available: true }] },
  };
  vi.spyOn(apiClient, "get").mockImplementation(async path => ({ data: replies[path] }) as never);
  const post = vi.spyOn(apiClient, "post").mockRejectedValue(new Error("Unexpected write"));
  const client = new QueryClient();
  client.setQueryData(["session"], { id: "a" });
  client.setQueryData(["platform-policy"], { accessMode: "PUBLIC" });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  const render = (pageId?: string) => act(async () => {
    root.render(<MemoryRouter><QueryClientProvider client={client}>
      <ProfileNotices pageId={pageId} />
    </QueryClientProvider></MemoryRouter>);
  });
  const links = () => [...container.querySelectorAll("a")].map(link => link.getAttribute("href"));
  try {
    await render();
    await tick(20);
    await act(async () => { await import("../src/features/settings/profile-actions"); });
    await tick(20);
    expect(container.querySelectorAll("article")).toHaveLength(1);
    expect(links()).toEqual(["/plans", "/referrals/exchange", "/settings?extensionPage=club"]);
    const trigger = container.querySelector<HTMLButtonElement>("[aria-haspopup=dialog]")!;
    expect(trigger.textContent).toBe("settings.extensionActions.quests");
    await act(async () => trigger.click());
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("quests.claim");
    expect(document.querySelector('[role="dialog"]')?.textContent).not.toContain("quests.pointsBalance");
    expect(document.querySelector('[role="dialog"]')?.textContent).not.toContain("quests.exchangeLink");
    await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    await tick(20);
    expect(document.activeElement).toBe(trigger);
    await render("club");
    await tick(20);
    expect(links()).toEqual(["/settings", "/plans", "/referrals/exchange"]);
    replies["/quests"] = { quests: [] };
    replies["/referrals/exchange/options"] = { exchangeEnabled: true, types: [{ enabled: true, available: false }] };
    await tick(60_010);
    expect(links()).toEqual(["/settings", "/plans"]);
    expect(container.querySelector("[aria-haspopup=dialog]")).toBeNull();
    act(() => { client.setQueryData(["platform-policy"], { accessMode: "PURCHASE_BLOCKED" }); });
    await tick(20);
    expect(links()).toEqual(["/settings"]);
    replies["/me/extension-cards"] = [];
    await tick(30_010);
    expect(container.querySelector("article")).toBeNull();
    expect(post).not.toHaveBeenCalled();
  } finally {
    act(() => root.unmount());
    container.remove();
    client.clear();
  }
});

it("waits for policy and fetches no quest or exchange details for a plans-only notice", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  const title = { ru: "Тарифы", en: "Plans" };
  const card = { id: "plans", component: "notice", tone: "info", title, message: title, actions: ["plans"] };
  const get = vi.spyOn(apiClient, "get").mockImplementation(async path => {
    if (path === "/me/extension-cards") return { data: [card] } as never;
    throw new Error("Unavailable");
  });
  const client = new QueryClient();
  client.setQueryData(["session"], { id: "a" });
  const container = document.createElement("div");
  const root = createRoot(container);
  const tick = () => act(async () => { await vi.advanceTimersByTimeAsync(20); });
  try {
    await act(async () => root.render(<MemoryRouter><QueryClientProvider client={client}>
      <ProfileNotices />
    </QueryClientProvider></MemoryRouter>));
    await tick();
    await act(async () => { await import("../src/features/settings/profile-actions"); });
    await tick();
    expect(container.querySelector("article")).not.toBeNull();
    expect(container.querySelector("a")).toBeNull();
    for (const accessMode of ["PUBLIC", "RESTRICTED", "REG_BLOCKED"]) {
      act(() => { client.setQueryData(["platform-policy"], { accessMode }); });
      await tick();
      expect(!!container.querySelector("a")).toBe(accessMode !== "RESTRICTED");
    }
    act(() => { client.setQueryData(["session"], null); });
    await tick();
    expect(container.querySelector("a")).toBeNull();
    expect(get.mock.calls.map(([path]) => path)).toEqual(["/me/extension-cards", "/platform-policy"]);
  } finally {
    act(() => root.unmount());
    client.clear();
  }
});

it("opens a module tab, plays via the panel, restarts on a revision change and drops a revoked module", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  const title = { ru: "Игра", en: "Game" };
  const card = { id: "station", component: "flow", tone: "info", title, message: title, revision: 1, passPercent: 75 };
  const step = { done: false, text: { ru: "Шаг", en: "Step" }, choices: [title, title] };
  const get = vi.spyOn(apiClient, "get").mockResolvedValue({ data: [card, { ...card, id: "bad", passPercent: 0 }] });
  const post = vi.spyOn(apiClient, "post").mockResolvedValue({ data: step })
    .mockResolvedValueOnce({ data: step }).mockResolvedValueOnce({ data: { done: true, score: 1, total: 1, passed: true } });
  const client = new QueryClient();
  const container = document.createElement("div");
  const root = createRoot(container);
  function Route() {
    const [params] = useSearchParams();
    const id = params.get("extensionPage");
    return id === null ? <ProfileNotices /> : <ProfileNotices pageId={id} />;
  }
  const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  try {
    await act(async () => {
      root.render(<MemoryRouter initialEntries={["/settings"]}><QueryClientProvider client={client}>
        <Route />
      </QueryClientProvider></MemoryRouter>);
    });
    await tick(10);
    expect(container.querySelectorAll("nav a")).toHaveLength(2);
    expect(post).not.toHaveBeenCalled();
    await act(async () => container.querySelectorAll<HTMLAnchorElement>("nav a")[1]!.click());
    await tick(10);
    expect(container.querySelector("a[aria-current]")?.textContent).toBe("Игра");
    expect(container.querySelector("h2")?.textContent).toBe("Шаг");
    await act(async () => container.querySelectorAll("button")[1]!.click());
    await tick(10);
    expect(post).toHaveBeenLastCalledWith("/me/extension-flow", { id: "station", revision: 1, path: [1] }, expect.anything());
    expect(container.querySelector("h2")?.textContent).toBe("settings.flow.win");
    await act(async () => container.querySelector("button")!.click());
    await tick(10);
    expect(container.querySelector("h2")?.textContent).toBe("Шаг");
    await act(async () => container.querySelector("button")!.click());
    await tick(10);
    get.mockResolvedValue({ data: [{ ...card, revision: 2 }] });
    await tick(30_010);
    expect(post).toHaveBeenLastCalledWith("/me/extension-flow", { id: "station", revision: 2, path: [] }, expect.anything());
    get.mockResolvedValue({ data: [] });
    await tick(30_010);
    expect(container.querySelector("article")).toBeNull();
    expect(container.textContent).toContain("settings.extensionPage.unavailable");
  } finally {
    act(() => root.unmount());
    client.clear();
  }
});

it("opens a calculation tab, requests a result on submit and drops it on revision change", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  const title = { ru: "Расход", en: "Usage" };
  const action = { ru: "Рассчитать", en: "Calculate" };
  const card = { id: "tool", component: "compute", tone: "info", title, message: title, revision: 1, compute: {
    action, inputs: [{ label: title, min: 1, max: 10, initial: 5 }],
    outputs: [{ label: title }, { label: title, labels: [title, action] }],
  } };
  const get = vi.spyOn(apiClient, "get").mockResolvedValue({ data: [card] });
  const post = vi.spyOn(apiClient, "post").mockResolvedValueOnce({ data: { revision: 1, results: [10, 1] } })
    .mockResolvedValueOnce({ data: { revision: 1, results: [10, 3] } });
  const client = new QueryClient();
  const container = document.createElement("div");
  const root = createRoot(container);
  const tick = () => act(async () => { await vi.advanceTimersByTimeAsync(5_010); });
  try {
    await act(async () => {
      root.render(<MemoryRouter><QueryClientProvider client={client}>
        <ProfileNotices pageId="tool" />
      </QueryClientProvider></MemoryRouter>);
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(container.querySelector("nav a[aria-current]")?.textContent).toBe("Расход");
    expect(post).not.toHaveBeenCalled();
    const submit = () => act(async () => {
      container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await submit();
    expect(post).toHaveBeenCalledWith("/me/extension-compute", { id: "tool", revision: 1, inputs: [5] }, expect.objectContaining({ timeout: 12000 }));
    expect(container.querySelector("dd")?.textContent).toBe("10");
    get.mockResolvedValue({ data: [{ ...card, revision: 2 }] });
    await tick();
    expect(container.querySelector("dd")).toBeNull();
    await submit();
    expect(container.querySelector("[role=alert]")?.textContent).toBe("settings.compute.failed");
    get.mockResolvedValue({ data: [] });
    await tick();
    expect(container.querySelector("form")).toBeNull();
  } finally {
    act(() => root.unmount());
    client.clear();
  }
});

it("only enables a FullStack launch at its advertised cabinet location", async () => {
  const title = { ru: "Помощник", en: "Helper" }
  const example = { id:"notice", title, component:"notice", tone:"info", message:title, revision:1 }
  const get = vi.spyOn(apiClient, "get")
  for (const [runtime, slot] of Object.entries({
    plans:"plans", support:"support", referrals:"referrals", transactions:"settings.transactions",
    notifications:"settings.notifications", faq:"settings.faq", promo:"promo", events:"events",
  })) {
    const card = { ...example, runtime }
    get.mockResolvedValue({ data:[card,{...card,revision:0},{...card,runtime:"constructor"}] })
    const { signal } = new AbortController()
    expect(await getPlacementNotices("cabinet."+slot,signal)).toEqual([card])
    expect(await getPlacementNotices("cabinet.login",signal)).toEqual([])
    expect(await getPlacementNotices("cabinet.subscription",signal)).toEqual([])
  }
})

it("ignores an old off answer and rediscovers the slot when the same window is focused", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  const title = { ru: "Срок", en: "Duration" };
  const data = [{ id: "notice", title, component: "notice", tone: "info", message: title }];
  const off = { data: [], headers: { "x-reiwa-placements": "off" } };
  let release!: () => void;
  const get = vi.spyOn(apiClient, "get").mockImplementationOnce(() => new Promise(resolve => {
    release = () => resolve(off);
  })).mockResolvedValueOnce({ data: [] }).mockResolvedValueOnce(off).mockResolvedValue({ data });
  const stale = getPlacementNotices("cabinet.renew", new AbortController().signal);
  await getPlacementNotices("cabinet.plans", new AbortController().signal);
  release();
  await stale;
  const client = new QueryClient();
  const container = document.createElement("div");
  const root = createRoot(container);
  const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  try {
    await act(async () => root.render(<QueryClientProvider client={client}>
      <Placements path="/plans"><input defaultValue="native" /></Placements>
    </QueryClientProvider>));
    await tick(10);
    const native = container.querySelector("input");
    expect(get).toHaveBeenCalledTimes(3);
    expect(container.textContent).toBe("");
    await tick(5000);
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
      window.dispatchEvent(new Event("pageshow"));
    });
    await tick(20);
    expect(get).toHaveBeenCalledTimes(4);
    expect(container.textContent).toContain("Срок");
    get.mockResolvedValue({ data: [] });
    await tick(30_010);
    expect(container.textContent).toBe("");
    expect(container.querySelector("input")).toBe(native);
  } finally {
    act(() => root.unmount());
    client.clear();
  }
});

it("places blocks around the native screen, removes them on route changes and backs off on an old panel", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const title = { ru: "Срок", en: "Duration" };
  const make = (position: string) => ({
    id: position, title, component: "notice", tone: "info", placement: { position, order: 10 },
    message: { ru: position, en: position },
  });
  const get = vi.spyOn(apiClient, "get").mockResolvedValueOnce({ data: [make("before"), make("after")] })
    .mockResolvedValue({ data: [], headers: { "x-reiwa-placements": "off" } });
  const client = new QueryClient();
  const container = document.createElement("div");
  const root = createRoot(container);
  async function render(path: string) {
    await act(async () => root.render(<QueryClientProvider client={client}>
      <Placements path={path}><p>Native</p></Placements>
    </QueryClientProvider>));
    for (let i = 0; i < 6; i++) await act(async () => { await new Promise(done => setTimeout(done, 10)); });
  }
  try {
    await render("/renew");
    expect(container.textContent).toMatch(/before.*Native.*after/);
    const native = container.children[1];
    await render("/plans");
    expect(container.textContent).toBe("Native");
    expect(container.firstElementChild).toBe(native);
    await render("/dashboard");
    expect(get).toHaveBeenCalledTimes(2);
  } finally {
    act(() => root.unmount());
    client.clear();
  }
});
