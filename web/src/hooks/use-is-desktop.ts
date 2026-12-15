import { useState, useSyncExternalStore } from "react";

import { readTelegramLaunchInitData } from "@/lib/telegram-launch-params";

/** Viewport width (px) at/above which the cabinet switches to the desktop shell. */
export const DESKTOP_BREAKPOINT_PX = 1024;

const mobile = () => false;
const noop = () => {};

function desktopViewport() {
  // Telegram Desktop and Telegram Web still use the Mini App shell, even
  // when the Telegram script has not arrived. Keep that choice across resizes.
  if (
    typeof window === "undefined" ||
    readTelegramLaunchInitData() !== null ||
    window.Telegram?.WebApp?.initData
  ) {
    return { matches: mobile, subscribe: () => noop };
  }

  const media = window.matchMedia?.(`(min-width: ${DESKTOP_BREAKPOINT_PX}px)`);
  return {
    matches: () => media?.matches ?? window.innerWidth >= DESKTOP_BREAKPOINT_PX,
    subscribe(notify: () => void) {
      if (media?.addEventListener) {
        media.addEventListener("change", notify);
        return () => media.removeEventListener("change", notify);
      }
      // Older WebViews may only implement the legacy MediaQueryList API.
      if (media?.addListener) {
        media.addListener(notify);
        return () => media.removeListener(notify);
      }
      window.addEventListener("resize", notify);
      return () => window.removeEventListener("resize", notify);
    },
  };
}

/** Pick the right shell on the first client render, before mounting either nav. */
export function useIsDesktop(): boolean {
  const [viewport] = useState(desktopViewport);
  return useSyncExternalStore(viewport.subscribe, viewport.matches, mobile);
}
