/**
 * SubscriptionActions
 * ───────────────────
 * Row of three icon+label action buttons directly below the subscription card.
 * These are actions **on the current subscription**:
 *   - Connect (Link2) — raises `onConnect`; the page decides what connecting
 *     means (today: opens the subscription URL instead of copying it).
 *   - Change plan (ArrowUpDown) — the plan change, up or down («Сменить тариф»)
 *   - Renew (RotateCcw) — navigates to plans with renew intent
 *
 * Buy and Promo live in the page header (top-right corner icons) since they
 * are global actions not tied to a specific subscription card.
 */

import { ArrowUpDown, Link2, Plus, RotateCcw } from "lucide-react";
import { lazy, Suspense, useContext, useId, useState } from "react";
import { HomeActionLayout } from "@/features/extensions/home-actions";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { useQuery } from "@tanstack/react-query";

import type { Subscription } from "@/types/api";
import { isUpgradeClosedForLifetime } from "@/features/renewal/lifetime-renewal";
import { getSubscriptionAddOns } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import {
  canRenewSubscription,
  invokeRenewSubscriptionAction,
  renewalReasonKey,
} from "./subscription-action-policy";

const StudioView = lazy(() => import('@/features/extensions/studio-view').catch(() => ({
  default: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
})));

interface SubscriptionActionsProps {
  subscription: Subscription | null;
  onConnect: () => void;
  onUpgrade: () => void;
  onRenew: () => void;
  /** Upgrade / top-up are new purchases — disable under PURCHASE_BLOCKED / RESTRICTED. */
  purchasesBlocked?: boolean;
  /** RESTRICTED freezes the whole money path, including renewal. */
  restricted?: boolean;
  /** Authoritative action policy for this exact subscription id. */
  policyCanRenew?: boolean;
  /**
   * The same policy saying the subscription has no end date, so there is
   * nothing to renew. Absent from a panel older than the rule.
   */
  policyLifetime?: boolean;
  /** A transient presentation (for example deletion) owns the card. */
  disabled?: boolean;
  /**
   * Draw a ring round «Подключить» — a deep link asked for the connect page and
   * the operator's door is the EXTERNAL one, which only the customer's own tap
   * may open (a new tab without a gesture is a blocked pop-up).
   */
  connectHighlighted?: boolean;
}

export function SubscriptionActions({
  subscription,
  onConnect,
  onUpgrade,
  onRenew,
  purchasesBlocked = false,
  restricted = false,
  policyCanRenew,
  policyLifetime,
  disabled = false,
  connectHighlighted = false,
}: SubscriptionActionsProps) {
  const { t, i18n } = useTranslation();
  const layout = useContext(HomeActionLayout);
  // A slow response must never move a control under a finger or keyboard focus.
  const [locked, setLocked] = useState<{ value: typeof layout }>();
  const current = locked && (!locked.value?.studio || locked.value.studio.key === layout?.studio?.key) ? locked.value : layout;
  const freeze = () => setLocked(previous => previous ?? { value: layout });
  const navigate = useNavigate();
  const renewalReasonId = useId();
  const sub = subscription;
  const hasUrl = !!sub?.url;
  const isActive = sub?.status === "ACTIVE" || sub?.status === "LIMITED";
  // Renewing/upgrading an EXPIRED subscription is explicitly supported by the
  // backend (it only excludes DELETED subscriptions from renewal/upgrade
  // eligibility) — an expired sub is exactly the case a user most needs to
  // renew. Top-up (add-ons) stays gated on `isActive`: it raises limits on a
  // LIVE Remnawave profile, which the backend rejects outright once expired.
  const canRenewOrUpgrade =
    sub?.status === "ACTIVE" || sub?.status === "LIMITED" || sub?.status === "EXPIRED";
  const canRenew = canRenewSubscription(sub, restricted, policyCanRenew);
  // Why «Продлить» is not offered: a trial is upgraded, and a subscription
  // with no end date has nothing to renew.
  const reasonKey = renewalReasonKey(sub, policyLifetime);
  const renewalReason = reasonKey === null ? null : t(reasonKey);
  // Nor is its plan changed by a purchase (`features/renewal/lifetime-renewal.ts`):
  // «Сменить тариф» is closed, and says why.
  const upgradeClosed = isUpgradeClosedForLifetime(sub, policyLifetime);
  const upgradeReasonId = useId();
  // A lifetime subscription's two notes are not SHOWN (the owner, 31.10.2026:
  // the greyed-out buttons and the ∞ on the card already say nothing is to be
  // done). They stay in the page as the buttons' `aria-describedby`, so a
  // screen reader still hears why. The trial's note stays visible: it names
  // something to do — change the plan.
  const LIFETIME_NOTE = "sr-only";
  const renewalNoteClass =
    reasonKey === "renewal.reason.lifetime"
      ? LIFETIME_NOTE
      : "col-span-full px-1 pt-1 text-xs leading-relaxed text-[color:var(--brand-muted-foreground)]";

  // Top-up (докупка) is only meaningful when the subscription actually has
  // eligible add-on options. Query the SAME v2 subscription-scoped eligibility
  // the /addons wizard uses (shared React Query cache key) and disable the
  // button when it resolves to zero eligible add-ons — so the user never lands
  // on a dead-end "no add-ons" screen. The backend gates finite-baseline +
  // plan applicability server-side, so there is no client-side limit filter to
  // keep in sync. Enabled only for an active, purchasable subscription.
  const { data: eligibility } = useQuery({
    queryKey: ["add-ons-eligibility", sub?.id ?? null],
    queryFn: () => getSubscriptionAddOns(sub?.id ?? ""),
    enabled: isActive && !purchasesBlocked && !!sub?.id,
    staleTime: 60_000,
  });
  const noAddOnsAvailable = eligibility !== undefined && eligibility.addOns.length === 0;

  const actions = {
    connect: (
      <ActionButton key="connect"
        icon={<Link2 className="h-5 w-5" />}
        label={t("card.actions.connect")}
        disabled={disabled || !hasUrl}
        reason={!disabled && !hasUrl && isActive ? t("readFailure.connect") : undefined}
        // Signals the intent and nothing else. Opening the link used to happen
        // HERE as well as in the parent's `onConnect`, so one tap opened the
        // same URL twice and fired two haptics — invisible in Telegram, which
        // swallows the second `openLink`, and a stray second tab in a browser.
        // The parent owns the action because the parent is where "outside vs
        // inside the cabinet" will be decided.
        onClick={onConnect}
        // Found by the dashboard to scroll to and focus when a deep link
        // points the customer here.
        connectAction
        highlighted={connectHighlighted}
      />
    ),
    upgrade: (
      <ActionButton key="upgrade"
        icon={<ArrowUpDown className="h-5 w-5" />}
        label={t("card.actions.upgrade")}
        disabled={disabled || !canRenewOrUpgrade || purchasesBlocked || upgradeClosed}
        ariaDescribedBy={upgradeClosed ? upgradeReasonId : undefined}
        onClick={() => {
          // The attribute stops a tap; this stops a stale render or a
          // programmatic click, as the renewal's own guard does.
          if (!upgradeClosed) onUpgrade();
        }}
      />
    ),
    renew: (
      <ActionButton key="renew"
        icon={<RotateCcw className="h-5 w-5" />}
        label={t("card.actions.renew")}
        disabled={disabled || !canRenew}
        ariaDescribedBy={renewalReason ? renewalReasonId : undefined}
        onClick={() => {
          invokeRenewSubscriptionAction({
            subscription: sub,
            restricted,
            policyCanRenew,
            onRenew,
          });
        }}
      />
    ),
    topUp: (
      <ActionButton key="topUp"
        icon={<Plus className="h-5 w-5" />}
        label={t("card.actions.topUp")}
        reason={!disabled && !purchasesBlocked && isActive && noAddOnsAvailable ? t("readFailure.options") : undefined}
        disabled={
          disabled || !isActive || purchasesBlocked || noAddOnsAvailable
        }
        onClick={() =>
          navigate(sub?.id ? `/addons?subscriptionId=${encodeURIComponent(sub.id)}` : "/addons")
        }
      />
    ),
  };
  const order = current?.order ?? ['connect', 'upgrade', 'renew', 'topUp'] as const;
  const controls = (
    <div className={cn("mt-5 grid gap-2 px-5", current?.columns === 2 ? "grid-cols-2" : "grid-cols-4")}
      onPointerDownCapture={freeze} onFocusCapture={freeze}>
      {order.map(key => actions[key])}
      {renewalReason ? (
        <p
          id={renewalReasonId}
          role="note"
          className={renewalNoteClass}
        >
          {renewalReason}
        </p>
      ) : null}
      {upgradeClosed ? (
        <p
          id={upgradeReasonId}
          role="note"
          className={LIFETIME_NOTE}
        >
          {t("upgrade.lifetime")}
        </p>
      ) : null}
    </div>
  );
  if (!current?.studio || restricted || disabled) return controls;
  return <div className="mx-3 mt-4">
    <Suspense fallback={controls}>
      <StudioView scope={{ id: current.studio.id, revision: current.studio.revision, slot: 'cabinet.dashboard' }}
        app={current.studio.app} key={current.studio.key} side="cabinet"
        locale={i18n.language.startsWith('ru') ? 'ru' : 'en'}>{controls}</StudioView>
    </Suspense>
  </div>;
}

function ActionButton({
  icon,
  label,
  disabled,
  onClick,
  ariaDescribedBy,
  reason,
  connectAction = false,
  highlighted = false,
}: {
  icon: React.ReactNode;
  label: string;
  disabled?: boolean;
  onClick: () => void;
  ariaDescribedBy?: string;
  reason?: string;
  connectAction?: boolean;
  highlighted?: boolean;
}) {
  const reasonId = useId();
  return (
    <>
      <button
        data-motion-action=""
        onClick={onClick}
        disabled={disabled}
        aria-describedby={reason ? reasonId : ariaDescribedBy}
        data-connect-action={connectAction ? "" : undefined}
        data-highlighted={highlighted ? "" : undefined}
        className={cn(
          "flex flex-col items-center gap-1.5 rounded-[var(--radius-item)] border border-[color:var(--color-border-soft)] bg-[color:var(--color-surface)] px-1 py-3 transition-all duration-150 hover:bg-[color:var(--color-surface-high)] active:scale-95 disabled:pointer-events-none disabled:opacity-40",
          highlighted &&
            "border-(--brand-ink) ring-2 ring-(--brand-ink) ring-offset-2 ring-offset-(--brand-bg-primary)",
        )}
      >
        <span className="text-(--brand-ink-text)">{icon}</span>
        {/* Two lines, not an ellipsis: «Сменить тариф» does not fit a quarter of a
            phone's width on one, and «Сменить та…» names nothing. */}
        <span className="line-clamp-2 w-full px-0.5 text-center text-[10.5px] font-medium leading-tight text-[color:var(--brand-foreground)]">{label}</span>
      </button>
      {reason && (
        <p className="order-last col-span-full px-1 text-xs leading-relaxed text-(--brand-muted-foreground)" id={reasonId}>
          {reason}
        </p>
      )}
    </>
  );
}
