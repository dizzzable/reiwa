// These same imports back React.lazy. Warming only downloads page code, never
// personal data. Don't keep failed promises or turn a failed hint into a failed tab.
export const navLoaders = {
  "/dashboard": () => import("@/features/dashboard/dashboard-page"),
  "/subscription/devices": () => import("@/features/subscription/devices-page"),
  "/partner": () => import("@/features/partner/partner-page"),
  "/plans": () => import("@/features/plans/plans-page"),
  "/activity": () => import("@/features/activity/activity-page"),
  "/promo": () => import("@/features/promo/promo-page"),
  "/referrals": () => import("@/features/referrals/referrals-page"),
  "/settings": () => import("@/features/settings/settings-page"),
  "/settings/faq": () => import("@/features/settings/faq-page"),
  "/support": () => import("@/features/support/support-page"),
};

export function warmNavPage(to: string): void {
  if (!Object.prototype.hasOwnProperty.call(navLoaders, to) || typeof navigator === "undefined") return;
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (navigator.onLine === false || connection?.saveData) return;
  void navLoaders[to as keyof typeof navLoaders]().catch(() => {});
}

// Keyboard focus and pointer press precede activation. No hover sweep, timer
// or awaited promise. Normal links still work without pointer/network APIs.
export function navIntent(to: string, active: boolean) {
  if (active) return {};
  const warm = () => warmNavPage(to);
  return { onFocus: warm, onPointerDown: warm };
}
