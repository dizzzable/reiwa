import { useLayoutEffect } from "react";
import type { TelegramWebApp } from "@/types/telegram";

const events = ["fullscreenChanged", "safeAreaChanged", "contentSafeAreaChanged", "viewportChanged"] as const;

function pixels(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

export function useTelegramSafeArea(telegram?: TelegramWebApp | null) {
  useLayoutEffect(() => {
    if (!telegram) return;
    const root = document.documentElement;
    const clear = () => {
      delete root.dataset.tgFullscreen;
      root.style.removeProperty("--app-tg-system-top");
      root.style.removeProperty("--app-tg-controls-top");
    };
    const sync = () => {
      if (!telegram.isFullscreen) {
        clear();
        return;
      }
      const system = pixels(telegram.safeAreaInset?.top);
      const controls = pixels(telegram.contentSafeAreaInset?.top);
      root.dataset.tgFullscreen = "true";
      root.style.setProperty("--app-tg-system-top", `${system}px`);
      // Fullscreen can arrive before the host sends its first content inset.
      root.style.setProperty("--app-tg-controls-top", `${controls || 44}px`);
    };
    sync();
    if (telegram.onEvent && telegram.offEvent) {
      for (const event of events) telegram.onEvent(event, sync);
    }
    return () => {
      for (const event of events) telegram.offEvent?.(event, sync);
      clear();
    };
  }, [telegram]);
}
