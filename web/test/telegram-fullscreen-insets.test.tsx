// @vitest-environment jsdom
import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { useTelegramSafeArea } from "../src/hooks/use-telegram-safe-area";
import type { TelegramWebApp } from "../src/types/telegram";

function Probe({ bridge }: { bridge: TelegramWebApp | null }) {
  useTelegramSafeArea(bridge);
  return null;
}

it("tracks a late fullscreen bridge, changing insets and exit without leaving a gap", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const events = new Map<string, () => void>();
  const tg = {
    isFullscreen: true,
    safeAreaInset: { top: 26 },
    contentSafeAreaInset: { top: 0 },
    onEvent: (name: string, cb: () => void) => events.set(name, cb),
    offEvent: (name: string, cb: () => void) => {
      if (events.get(name) === cb) events.delete(name);
    },
  };
  const root = createRoot(document.createElement("div"));
  const html = document.documentElement;
  const render = (bridge: TelegramWebApp | null) =>
    act(() => root.render(<StrictMode><Probe bridge={bridge} /></StrictMode>));
  try {
    render(null);
    expect(html.dataset.tgFullscreen).toBeUndefined();
    render(tg as unknown as TelegramWebApp);
    expect(html.dataset.tgFullscreen).toBe("true");
    expect(html.style.getPropertyValue("--app-tg-controls-top")).toBe("44px");
    tg.contentSafeAreaInset.top = 56;
    events.get("contentSafeAreaChanged")!();
    expect(html.style.getPropertyValue("--app-tg-controls-top")).toBe("56px");
    tg.safeAreaInset.top = 38;
    events.get("safeAreaChanged")!();
    expect(html.style.getPropertyValue("--app-tg-system-top")).toBe("38px");
    tg.isFullscreen = false;
    events.get("fullscreenChanged")!();
    expect(html.dataset.tgFullscreen).toBeUndefined();
    expect(html.style.getPropertyValue("--app-tg-system-top")).toBe("");
    tg.isFullscreen = true;
    events.get("fullscreenChanged")!();
    expect(html.dataset.tgFullscreen).toBe("true");
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
  expect(events.size).toBe(0);
  expect(html.dataset.tgFullscreen).toBeUndefined();
});
