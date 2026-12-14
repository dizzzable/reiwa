// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useSearchParams } from "react-router";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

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
