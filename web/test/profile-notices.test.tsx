// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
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
