/**
 * SideNav (desktop)
 * ─────────────────
 * Persistent left sidebar shown on wide web viewports (see `useIsDesktop`).
 * Renders the same primary destinations as the mobile `BottomNav` but as a
 * vertical list with always-visible labels, plus a brand header and a couple
 * of quick actions (Buy / Promo). The active item is highlighted with a
 * brand-tinted pill that slides between entries (shared `layoutId`).
 *
 * The mobile BottomNav and this SideNav both consume `useNavTabs`, so the
 * destination set stays in lockstep across the two shells.
 */

import { domMax, LazyMotion, m } from "motion/react";
import { NavLink, useLocation } from "react-router";
import { useTranslation } from "react-i18next";
import { LogOut, MessageSquare } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/utils";
import { navIntent } from "./nav-loaders";
import { useBranding } from "@/lib/branding-provider";
import { ReiwaLogo } from "@/components/ui/reiwa-logo";
import { resolveActiveTabTo, useNavTabs, type NavTab } from "@/components/layout/use-nav-tabs";
import { ReferralInviteCard } from "@/components/layout/referral-invite-card";
import { SignOutConfirmDialog } from "@/components/layout/sign-out-confirm-dialog";
import { useSignOut } from "@/features/auth/use-sign-out";
import i18n from "i18next"

export function SideNav() {
  const location = useLocation();
  const { t } = useTranslation();
  const { branding } = useBranding();
  const [showSignOut, setShowSignOut] = useState(false);
  const signOut = useSignOut();
  const baseTabs = useNavTabs();

  const supportTab: NavTab = {
    to: "/support",
    icon: MessageSquare,
    label: t("bottomNav.support"),
    testId: "tab-support",
    matchPrefix: ["/support"],
  };
  // Desktop convenience: when the operator hasn't already surfaced Support as
  // its own nav destination, inject it before Settings (mobile keeps it under
  // Settings to save bottom-nav space). When Support IS a configured nav item
  // it's already in `baseTabs` (carrying its unread badge), so we must not add
  // it twice. The injected link intentionally has NO badge — for that case the
  // header bell still surfaces support replies, so we don't double-indicate.
  const hasSupport = baseTabs.some((tab) => tab.to === "/support");
  const tabs: readonly NavTab[] = hasSupport
    ? baseTabs
    : baseTabs.flatMap((tab) =>
        tab.to === "/settings"
          ? [supportTab, { ...tab, matchPrefix: tab.matchPrefix.filter((p) => p !== "/support") }]
          : [tab],
      );

  // Present only when the operator surfaced the referral destination AND the
  // user is not an active partner — `useNavTabs` swaps this slot for
  // `/partner` in that case, so one lookup answers both questions.
  const referralsInNav = tabs.some((tab) => tab.to === "/referrals" && tab.showInvite);

  return (
    <LazyMotion features={domMax} strict>
    <nav
      aria-label={i18n.t("common.primaryNav")}
      className="flex h-full w-64 shrink-0 flex-col gap-2 border-r border-[var(--color-border-soft)] bg-[var(--color-surface)] px-3 py-5 backdrop-blur-xl"
    >
      {/* Brand header */}
      <div className="flex items-center gap-2.5 px-3 pb-4">
        {branding.logoUrl ? (
          <img
            src={branding.logoUrl}
            alt={branding.brandName}
            className="size-8 shrink-0 rounded-lg object-contain"
          />
        ) : (
          <ReiwaLogo className="size-8 shrink-0 text-(--brand-ink)" title={branding.brandName} />
        )}
        <span className="truncate text-base font-semibold text-[var(--brand-foreground)]">{branding.brandName}</span>
      </div>

      {/* Primary destinations */}
      <ul className="flex min-h-0 flex-col gap-1 overflow-y-auto">
        {(() => {
          const activeTo = resolveActiveTabTo(tabs, location.pathname);
          return tabs.map((tab) => {
          const isActive = tab.to === activeTo;
          const Icon = tab.icon;
          return (
            <li key={tab.to} className="relative">
              <NavLink
                to={tab.to}
                {...navIntent(tab.to, isActive)}
                data-testid={`side-${tab.testId}`}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "relative z-10 flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors duration-200 select-none",
                  isActive
                    ? "text-(--brand-primary-fg)"
                    : "text-[var(--brand-muted-foreground)] hover:bg-[var(--color-surface-high)] hover:text-[var(--brand-foreground)]",
                )}
              >
                {isActive && (
                  <m.span
                    layoutId="side-nav-active-pill"
                    className="absolute inset-0 -z-10 rounded-xl"
                    style={{ backgroundColor: "var(--brand-ink)" }}
                    transition={{ type: "spring", stiffness: 380, damping: 30 }}
                  />
                )}
                <Icon className="size-5 shrink-0" strokeWidth={isActive ? 2.25 : 1.75} />
                <span className="truncate">{tab.label}</span>
                {(tab.badge ?? 0) > 0 && (
                  <span className="ml-auto inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-rose-500 px-1.5 text-[10px] font-bold text-white">
                    {(tab.badge ?? 0) > 99 ? "99+" : tab.badge}
                  </span>
                )}
              </NavLink>
            </li>
          );
          });
        })()}
      </ul>

      {/*
        Footer: the referral promo, then sign out.
        ───────────────────────────────────────────
        `mt-auto` rather than a spacer: the nav is already `h-full flex-col`,
        so the footer claims the leftover height and stays put whether the
        operator surfaced three destinations or eight.

        SIGN OUT is DESKTOP ONLY, and MOVED rather than duplicated — the
        Settings screen hides its own copy at this breakpoint. Two live
        sign-out controls on one screen is not redundancy, it is two things to
        keep in step: the moment one grows a confirmation the other lacks, the
        same action means two different things depending on which door was
        used. Its colour is `--color-destructive`, not a Tailwind red scale —
        one fixed value in both themes, which is right for an irreversible
        action, but a NAMED one, so a palette that ever needs its own red has
        somewhere to say so. The control this replaced used `red-500/5` +
        `text-red-400`, which reads as an accident on a light ground and
        cannot be overridden at all.

        THE REFERRAL CARD is gated on `referralsInNav`, read off the SAME tab
        list this sidebar renders rather than re-derived from
        `branding.navItems`, and that one lookup settles two questions. The
        operator can hide the referral destination, and advertising it here
        would contradict that. And an active PARTNER gets `/partner` in that
        slot instead — for them the card would be an outright lie, because
        `createConfiguredRewards` creates nothing when the referrer is an
        active partner: the two programs deliberately never pay twice.
        Re-deriving either rule from a second source is how the sidebar would
        start disagreeing with its own navigation. Whether the program is
        switched on at all, and what it pays, is the card’s own business —
        those answers exist only upstream.
      */}
      <div className="mt-auto flex shrink-0 flex-col gap-3 pt-3">
        {referralsInNav && <ReferralInviteCard />}
        <button
          type="button"
          onClick={() => setShowSignOut(true)}
          data-testid="side-sign-out"
          className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-[var(--color-destructive)] transition-colors duration-200 select-none hover:bg-[color-mix(in_oklab,var(--color-destructive)_12%,transparent)]"
        >
          <LogOut className="size-5 shrink-0" strokeWidth={1.75} />
          <span className="truncate">{t("settings.signOut")}</span>
        </button>
      </div>

      <SignOutConfirmDialog
        open={showSignOut}
        onOpenChange={setShowSignOut}
        onConfirm={signOut.signOut}
        isPending={signOut.isPending}
      />
    </nav>
    </LazyMotion>
  );
}
