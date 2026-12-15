/**
 * BottomNav
 * ─────────
 * Three-destination bottom navigation following modern mobile design (Apple
 * HIG / Material 3 guidelines): icon + label per tab, single active item
 * highlighted with a pill background plus brand colour on the icon and label.
 *
 * Tabs:
 *   1. **Subscriptions** — primary destination (`/dashboard`).
 *   2. **Referral / Partner** — context-aware. The icon and label swap to
 *      `Handshake / Партнёр` once `partner.isActive === true`. We render
 *      both icons under one `<NavLink>` and crossfade with Framer Motion so
 *      the activation moment is visible to the user.
 *   3. **Settings** — `/settings`.
 *
 * Why three tabs and not four
 *   Industry research (Apple HIG, Google Material) and our own UX brief
 *   converge on **3-5 destinations max** for bottom nav. We bias toward the
 *   lower bound: every extra tab is competing pixel real estate on phones,
 *   and the SPA surfaces (Activity, Plans, Support) are reachable from
 *   inside the three primary destinations or via the dashboard FAB.
 *
 * Active state animation
 *   Framer Motion's shared `layoutId` translates the pill background between
 *   tabs with a spring transition — same pattern used by Apple's Wallet,
 *   Notion mobile, and most modern Telegram clients. No extra dependencies
 *   are pulled in; we already had `motion` from the previous SPA work.
 */

import { domMax, LazyMotion, m, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import { NavLink, useLocation } from "react-router";

import { cn } from "@/lib/utils";
import { navIntent } from "./nav-loaders";
import { useBranding } from "@/lib/branding-provider";
import {
  BOTTOM_NAV_CAPSULE_BORDER_PX,
  BOTTOM_NAV_CAPSULE_OFFSET_PX,
  BOTTOM_NAV_CAPSULE_PADDING_Y_PX,
  BOTTOM_NAV_ITEM_HEIGHT_PX,
} from "@/components/layout/bottom-nav-metrics";
import { resolveActiveTabTo, useNavTabs } from "@/components/layout/use-nav-tabs";
import { MAIN_CONTENT_ID } from "@/components/layout/skip-to-content-link";
import i18n from "i18next"

function useCollapsedLabel(enabled: boolean, path: string) {
  const [collapsedPath, setCollapsedPath] = useState<string | null>(null);
  if (collapsedPath && (collapsedPath !== path || !enabled)) setCollapsedPath(null);
  useEffect(() => {
    const main = document.getElementById(MAIN_CONTENT_ID);
    if (!enabled || !main) return;
    let anchor = main.scrollTop;
    const onScroll = () => {
      // Ignore tiny direction changes and iOS bounce at either end.
      const top = Math.max(0, Math.min(main.scrollTop, main.scrollHeight - main.clientHeight));
      if (top > 4 && Math.abs(top - anchor) < 16) return;
      setCollapsedPath(top > 4 && top > anchor ? path : null);
      anchor = top;
    };
    main.addEventListener("scroll", onScroll, { passive: true });
    return () => main.removeEventListener("scroll", onScroll);
  }, [enabled, path]);
  return enabled && collapsedPath === path;
}

export function BottomNav() {
  const location = useLocation();
  const tabs = useNavTabs();
  const activeTo = resolveActiveTabTo(tabs, location.pathname);
  const { branding } = useBranding();
  const navGap = branding.navGap ?? 2;
  const dynamic = branding.navMode === "dynamic";
  const collapsed = useCollapsedLabel(dynamic && branding.navCollapseOnScroll !== false, location.pathname);

  return (
    <LazyMotion features={domMax} strict>
    <nav
      aria-label={i18n.t("common.primaryNav")}
      className="relative"
      style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
    >
      {/* Outer glass capsule — hugs its content (width grows with the number
          of tabs) and stays centered, instead of stretching full-width. */}
      {/* `bottom-nav-pill` is what takes taps back: the slot this nav hangs
          in is full-width and click-through, so without it the capsule
          would be inert (`.bottom-nav-floating` in index.css). It also
          carries the tour anchor, because the spotlight rings the element
          it finds and on the slot it would ring the width of the screen.

          The box comes from `bottom-nav-metrics.ts` instead of `mb-3 border
          py-1.5` + `min-h-[52px]`, because the scroller's bottom inset is
          computed from those same numbers and the two must not drift. Only
          the paint is left to utilities — the border WIDTH is not among
          them: Tailwind reads `border-[var(--color-border-soft)]` as a
          colour, so the hairline exists only because of the width below. */}
      {dynamic ? (
        <DynamicPill tabs={tabs} activeTo={activeTo} gap={navGap} collapsed={collapsed} />
      ) : (
      <div
        data-tour="bottom-nav"
        className="bottom-nav-pill mx-auto w-fit max-w-[calc(100%-1.5rem)] rounded-3xl border-[var(--color-border-soft)] bg-[var(--color-surface-high)] px-1 backdrop-blur-2xl shadow-[0_8px_32px_rgba(0,0,0,0.18)]"
        style={{
          marginBottom: `${BOTTOM_NAV_CAPSULE_OFFSET_PX}px`,
          borderWidth: `${BOTTOM_NAV_CAPSULE_BORDER_PX}px`,
          paddingTop: `${BOTTOM_NAV_CAPSULE_PADDING_Y_PX}px`,
          paddingBottom: `${BOTTOM_NAV_CAPSULE_PADDING_Y_PX}px`,
        }}
      >
        <ul className="relative flex" style={{ gap: `${navGap}px` }}>
          {tabs.map((tab) => {
            const isActive = tab.to === activeTo;
            const Icon = tab.icon;
            const badge = tab.badge ?? 0;
            return (
              <li key={tab.to} className="relative min-w-0">
                <NavLink
                  to={tab.to}
                  {...navIntent(tab.to, isActive)}
                  data-testid={tab.testId}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "relative z-10 flex w-16 flex-col items-center justify-center gap-1 rounded-2xl px-1 py-2 font-medium transition-colors duration-200 select-none",
                    isActive
                      ? "text-(--brand-primary-fg)"
                      : "text-[var(--brand-muted-foreground)] hover:text-[var(--brand-foreground)]",
                  )}
                  style={{ minHeight: `${BOTTOM_NAV_ITEM_HEIGHT_PX}px` }}
                >
                  {/* Animated active-tab pill — slides between tabs via layoutId. */}
                  {isActive && (
                    <m.span
                      layoutId="bottom-nav-active-pill"
                      className="absolute inset-0 -z-10 rounded-2xl"
                      style={{ backgroundColor: "var(--brand-ink)" }}
                      transition={{
                        type: "spring",
                        stiffness: 380,
                        damping: 30,
                      }}
                    />
                  )}
                  <span className="relative">
                    <Icon
                      className="size-5 shrink-0"
                      strokeWidth={isActive ? 2.25 : 1.75}
                    />
                    {badge > 0 && (
                      <span
                        aria-hidden
                        className="absolute -right-2 -top-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold leading-none text-white ring-2 ring-[var(--color-surface-high)]"
                      >
                        {badge > 99 ? "99+" : badge}
                      </span>
                    )}
                  </span>
                  <span className="max-w-full truncate text-[10px] leading-none tracking-tight">
                    {tab.label}
                  </span>
                </NavLink>
              </li>
            );
          })}
        </ul>
      </div>
      )}
    </nav>
    </LazyMotion>
  );
}

function DynamicPill({ tabs, activeTo, gap, collapsed }: {
  tabs: ReturnType<typeof useNavTabs>;
  activeTo: ReturnType<typeof resolveActiveTabTo>;
  gap: number;
  collapsed: boolean;
}) {
  const reduced = useReducedMotion();
  const glide = reduced ? { duration: 0 } : { type: "spring" as const, stiffness: 410, damping: 36 };
  // Leave room for four 44px targets, the longest translated label and
  // the outer gutters before giving the operator's gap any remaining width.
  const gapBudget = 44 * (tabs.length - 1) + 158;
  return (
    <m.div
      layout
      transition={glide}
      data-tour="bottom-nav"
      data-nav-mode="dynamic"
      data-collapsed={collapsed}
      className="bottom-nav-pill mx-auto w-fit max-w-[calc(100%-1rem)] border border-[color:var(--color-border-soft)] bg-[color:var(--color-surface-high)] p-1 shadow-lg"
      style={{
        borderRadius: "var(--radius-pill)",
        marginBottom: BOTTOM_NAV_CAPSULE_OFFSET_PX,
        backdropFilter: "blur(var(--glass-blur, 0px))",
      }}
    >
      <ul className="relative flex" style={{ gap: `clamp(0px, (100vw - ${gapBudget}px) / ${Math.max(1, tabs.length - 1)}, ${gap}px)` }}>
        {tabs.map((tab) => {
          const active = tab.to === activeTo;
          const expanded = active && !collapsed;
          const Icon = tab.icon;
          const badge = tab.badge ?? 0;
          return (
            <m.li key={tab.to} layout="position" transition={glide} className="relative min-w-0">
              <NavLink
                to={tab.to}
                {...navIntent(tab.to, active)}
                data-testid={tab.testId}
                aria-label={badge ? `${tab.label}, ${i18n.t("dashboard.unread", { count: badge })}` : tab.label}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative isolate flex h-11 min-w-11 items-center justify-center rounded-[var(--radius-pill)] font-semibold select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--brand-ink)",
                  expanded ? "gap-1.5 px-3 max-[350px]:gap-1 max-[350px]:px-2" : "w-11",
                  active ? "text-(--brand-primary-fg)" : "text-[color:var(--brand-muted-foreground)] hover:text-[color:var(--brand-foreground)]",
                )}
              >
                {active && (
                  <m.span
                    layoutId="bottom-nav-active-pill"
                    transition={glide}
                    aria-hidden
                    className="absolute inset-0 -z-10 bg-(--brand-ink)"
                    style={{ borderRadius: "var(--radius-pill)" }}
                  />
                )}
                <span className="relative inline-flex shrink-0" aria-hidden>
                  <Icon className="size-5" strokeWidth={active ? 2.2 : 1.75} />
                  {badge > 0 && (
                    <span className={cn(
                      "absolute -top-2 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[9px] font-bold leading-none text-black ring-2 ring-[var(--color-surface-high)]",
                      expanded ? "-left-2" : "-right-2",
                    )}>
                      {badge > 99 ? "99+" : badge}
                    </span>
                  )}
                </span>
                {expanded && (
                  <m.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: reduced ? 0 : 0.16 }}
                    className="whitespace-nowrap text-[clamp(11px,3vw,13px)] leading-tight tracking-tight">
                    {tab.label}
                  </m.span>
                )}
              </NavLink>
            </m.li>
          );
        })}
      </ul>
    </m.div>
  );
}
