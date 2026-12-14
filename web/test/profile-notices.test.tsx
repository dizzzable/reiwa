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
  const card = {
    id: "a", component: "notice", tone: "info",
    title: { ru: "Поддержка", en: "Support" },
    message: { ru: "<b>Открыто</b>", en: "Open" },
  };
  const get = vi.spyOn(apiClient, "get").mockResolvedValue({ data: [card] });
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
    expect(container.querySelector("b")).toBeNull();
    locale.language = "en";
    await render();
    expect(container.querySelector("p")?.textContent).toBe("Open");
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
