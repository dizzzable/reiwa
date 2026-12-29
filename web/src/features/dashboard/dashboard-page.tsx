/**
 * Dashboard Page — Primary destination (tab "Подписки").
 *
 * Layout (top → bottom):
 *   1. Header with welcome text + quick-action icons (Buy, Promo) top-right.
 *   2. Subscription card carousel (bank-card style, swipeable).
 *   3. Action buttons row (Connect / Upgrade / Renew) — actions on current sub.
 *   4. Connected devices list.
 *
 * When the user has no subscriptions, the card area shows a CTA to purchase.
 */

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useLayoutEffect } from "react";
import { useCommittedRef } from "@/hooks/use-committed-ref";
import type { CSSProperties } from "react";
import { useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { motion, useReducedMotion } from "motion/react";
import { Activity, ShoppingCart, TicketPercent } from "lucide-react";

import { getActionPolicy, getAllSubscriptions,
  getSubscriptionDevices } from "@/lib/api-client";
import { useSession } from "@/hooks/use-session";
import { useBranding } from "@/lib/branding-provider";
import { useAccessMode } from "@/lib/use-access-mode";
import { AccessModeBanner } from "@/components/access-mode-banner";
import {
  isSubscriptionLimitReached,
  subscriptionLimitMessage,
} from "@/lib/subscription-limit";
import { trialToConvert } from "@/lib/trial-conversion";
import { cn } from "@/lib/utils";
import { ReiwaLogo } from "@/components/ui/reiwa-logo";
import { SubscriptionCarousel } from "./components/subscription-carousel";
import { ReadFailure } from "@/components/ui/load-error-card";
import { isReadDenied } from "@/lib/read-failure";
import { SubscriptionListLoading } from "./components/subscription-list-loading";
import { SubscriptionActions } from "./components/subscription-actions";
import { ConnectHelpBanner } from "./components/connect-help-banner";
import {
  pickConnectHelpSubscription,
  readConnectHelpDeepLink,
  type ConnectHelpRequest,
} from "./connect-help";
import { useConnectDoor } from "./use-connect-door";
import { DevicesList } from "./components/devices-list";
import { resolveDevicesViewState } from "@/lib/devices-view-state";
import { NotificationBell } from "./components/notification-bell";
import { useIconDecor } from "@/lib/icon-decor";
import { EmptySubscriptionCta } from "./components/empty-subscription-cta";
import { TrialCta } from "./components/trial-cta";
import {
  buildSubscriptionCarouselItems,
  resolveActiveCarouselItemKey,
  selectNewestUnfocusedProvisioningKey,
  subscriptionCarouselItemKey,
} from "./subscription-lifecycle-policy";
import { useSubscriptionProvisioning } from "./use-subscription-provisioning";
import { PushPromptCard } from "@/features/push-prompt/push-prompt-card";
import { subscriptionQueryKeys } from "@/lib/subscription-query-keys";
import { readSubscriptionParts } from "@/lib/subscription-parts";
import type { Subscription } from "@/types/api";

// Fetch optional shortcuts only after the subscription surface gets a paint.
const ActivityShortcuts = lazy(() => import('./components/activity-shortcuts').catch(() => ({
  default: () => <></>,
})));
const ActivityIndicator = lazy(() => import('./components/activity-indicator').catch(() => ({
  default: () => <></>,
})));

function useCompactHeader(enabled: boolean) {
  const header = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  useLayoutEffect(() => {
    const element = header.current;
    if (!enabled || !element) return;
    const measure = () => {
      const width = element.clientWidth;
      if (width > 0) setCompact(width <= 440);
    };
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [enabled]);
  return { header, grouped: enabled && compact };
}

const DEFAULT_HEADER_ACTIONS = ["promo", "quests", "wheel", "contests"] as const;
const noSubscriptions: readonly Subscription[] = [];

export default function DashboardPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { session } = useSession();
  const { branding } = useBranding();
  const { purchasesBlocked, restricted, known } = useAccessMode();
  const reduceMotion = useReducedMotion();
  const buyDecor = useIconDecor("buy");
  const shortcuts = branding.headerActions ?? DEFAULT_HEADER_ACTIONS;
  const { header, grouped } = useCompactHeader(shortcuts.length > 1);
  const promoDecor = useIconDecor("promo");
  const BuyGlyph = buyDecor.Glyph ?? ShoppingCart;
  const PromoGlyph = promoDecor.Glyph ?? TicketPercent;
  const queryClient = useQueryClient();

  // Active-discount glow for the promo shortcut: violet for the permanent
  // personal discount, amber for the one-time next-purchase discount, split
  // when both are set (they don't stack — personal takes priority on price —
  // but both are surfaced so the user sees what's active).
  const hasPersonalDiscount = (session?.personalDiscount ?? 0) > 0;
  const hasPurchaseDiscount = (session?.purchaseDiscount ?? 0) > 0;
  const promoGlowStyle = buildPromoGlowStyle(hasPersonalDiscount, hasPurchaseDiscount);

  // Fetch all subscriptions for the carousel
  const list = useQuery({
    queryKey: subscriptionQueryKeys.all,
    queryFn: getAllSubscriptions,
    networkMode: "always",
    staleTime: 30_000,
  });

  const { refetch: refetchSubscriptions } = list;
  const denied = isReadDenied(list.error);
  const allSubsData = denied ? undefined : list.data;
  // Three secondary requests no longer compete with a cold card read.
  // A slow subscription service must not block these independent sections.
  const [extrasReady, setExtrasReady] = useState(false);
  const surfaceReady = Boolean(allSubsData || list.isError);
  useEffect(() => {
    if (extrasReady) return;
    let timer: number | undefined;
    let frame = 0;
    const reveal = () => setExtrasReady(true);
    if (!surfaceReady) timer = window.setTimeout(reveal, 800);
    else if (typeof requestAnimationFrame === "function") {
      frame = requestAnimationFrame(() => { timer = window.setTimeout(reveal, 70); });
    } else timer = window.setTimeout(reveal, 70);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [extrasReady, surfaceReady]);

  // What «Подключить» means — the operator's door switch, read in one place
  // (`connect-door.ts`) for this page's button, the banner under the card and
  // the deep link below. The hook owns the catalog read, which also warms the
  // shared cache so the connect screen opens with its catalog already in hand.
  const door = useConnectDoor();

  // Capacity for multi-sub Buy gating (effective max folds per-user + global).
  const { data: actionPolicy } = useQuery({
    queryKey: subscriptionQueryKeys.actionPolicy(),
    queryFn: () => getActionPolicy(),
    enabled: !purchasesBlocked && trialToConvert(allSubsData?.subscriptions) === null,
    staleTime: 30_000,
  });

  const subscriptions = allSubsData?.subscriptions ?? noSubscriptions;
  const {
    runtimes: provisioningRuntimes,
    completeHandoff,
    startTrialProvisioning,
  } = useSubscriptionProvisioning();
  const [attempt, setAttempt] = useState(0);
  const hasProvisioning = provisioningRuntimes.length > 0;
  const refreshSubscriptions = useCallback(() => {
    void refetchSubscriptions({ cancelRefetch: false });
  }, [refetchSubscriptions]);
  const retrySubscriptions = async () => {
    await queryClient.cancelQueries({ queryKey: subscriptionQueryKeys.all, exact: true });
    setAttempt((previous) => previous + 1);
    refreshSubscriptions();
  };
  const focusedProvisioningPaymentIds = useRef(
    new Set(provisioningRuntimes.map((runtime) => runtime.receipt.paymentId)),
  );
  const carouselItems = useMemo(
    () =>
      buildSubscriptionCarouselItems(
        subscriptions,
        provisioningRuntimes,
      ),
    [provisioningRuntimes, subscriptions],
  );
  const carouselItemKeys = carouselItems.map((item) => item.key);
  const [activeItemKey, setActiveItemKey] = useState<string | null>(() =>
    selectNewestUnfocusedProvisioningKey(
      provisioningRuntimes,
      new Set<string>(),
    ),
  );
  const resolvedActiveItemKey = resolveActiveCarouselItemKey(
    carouselItemKeys,
    activeItemKey,
  );
  const activeItem =
    carouselItems.find((item) => item.key === resolvedActiveItemKey) ?? null;
  const canonicalActiveSubscription =
    activeItem?.kind === "subscription" ? activeItem.subscription : null;

  // Keep actions and devices aligned with the card that is visibly being
  // erased. Canonical data may already point to its neighbour after success,
  // but the dashboard must not show controls for one subscription beneath the
  // frozen visual of another.
  const [deleteGuardActive, setDeleteGuardActive] = useState(false);
  const [
    deleteGuardSubscription,
    setDeleteGuardSubscription,
  ] = useState<Subscription | null>(null);
  const canonicalActiveSubscriptionRef = useCommittedRef(canonicalActiveSubscription);
  const handleDeleteGuardActiveChange = useCallback(
    (active: boolean) => {
      setDeleteGuardActive(active);
      if (active) {
        setDeleteGuardSubscription(
          (current) =>
            current ?? canonicalActiveSubscriptionRef.current,
        );
      } else {
        setDeleteGuardSubscription(null);
      }
    },
    [canonicalActiveSubscriptionRef],
  );
  const activeSubscription =
    deleteGuardActive && deleteGuardSubscription !== null
      ? deleteGuardSubscription
      : canonicalActiveSubscription;
  const activeSubscriptionId: string | null =
    activeSubscription?.id ?? null;
  const { data: activeSubscriptionPolicy } = useQuery({
    queryKey: subscriptionQueryKeys.actionPolicy(activeSubscriptionId),
    queryFn: () => getActionPolicy(activeSubscriptionId as string),
    enabled: activeSubscriptionId !== null,
    staleTime: 30_000,
  });
  const hasCarouselItems = carouselItems.length > 0;
  // A list read never creates a subscription. Cached data (including an empty
  // list) stays usable while refreshing. Only a provisioning receipt animates.
  const subsLoading = !deleteGuardActive && !hasProvisioning && !allSubsData;
  const deleteGuardWasActive = useRef(false);

  useEffect(() => {
    const wasActive = deleteGuardWasActive.current;
    deleteGuardWasActive.current = deleteGuardActive;
    if (!wasActive || deleteGuardActive || hasCarouselItems) return;
    const frame = window.requestAnimationFrame(() => {
      const buyButton = document.querySelector<HTMLElement>(
        "[data-empty-subscription-buy]",
      );
      buyButton?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [deleteGuardActive, hasCarouselItems]);

  if (resolvedActiveItemKey !== activeItemKey) {
    setActiveItemKey(resolvedActiveItemKey);
  }

  useEffect(() => {
    const focusKey = selectNewestUnfocusedProvisioningKey(
      provisioningRuntimes,
      focusedProvisioningPaymentIds.current,
    );
    for (const runtime of provisioningRuntimes) {
      focusedProvisioningPaymentIds.current.add(runtime.receipt.paymentId);
    }
    if (focusKey !== null) {
      setActiveItemKey(focusKey);
    }
  }, [provisioningRuntimes]);

  // ── `/dashboard?connect=help[&subscriptionId=…]` ──────────────────────────
  //
  // Where a push click, the bot's «Подключить», the notification feed and the
  // pop-up all land: pick the card, then open the operator's door for it.
  //
  // READ OFF THE ADDRESS BAR, not through a router location hook. The app has
  // one router, a `BrowserRouter`, whose location IS the address bar, and this
  // page re-renders on every navigation (`useNavigate` subscribes it to the
  // location) — so a link that arrives while the dashboard is already open, a
  // push clicked with the cabinet on screen, is seen on the render that
  // navigation causes. The link is taken out of the address as it is read, so
  // a reload or Back never runs it twice.
  const addressPath = typeof window === "undefined" ? "" : window.location.pathname;
  const addressSearch = typeof window === "undefined" ? "" : window.location.search;
  const navigateRef = useCommittedRef(navigate);
  const pendingConnect = useRef<ConnectHelpRequest | null>(null);
  useEffect(() => {
    const request = readConnectHelpDeepLink(addressPath, addressSearch);
    if (request === null) return;
    pendingConnect.current = request;
    // `replace`: Back from the connect screen returns to the dashboard, not to
    // an address that would send the customer forward again.
    void navigateRef.current(request.cleanedPath, { replace: true });
  }, [addressPath, addressSearch, navigateRef]);

  // The card the deep link pointed at, while «Подключить» is ringed for it.
  const [connectHighlight, setConnectHighlight] = useState<string | null>(null);
  useEffect(() => {
    const connectRequest = pendingConnect.current;
    if (connectRequest === null) return;
    // It needs both answers: which cards exist, and what the operator's switch
    // says. Deciding before the switch is read would either bypass it or
    // point at a button that was about to do something else.
    if (subsLoading || !allSubsData || door.kind === null) return;
    pendingConnect.current = null;
    const target = pickConnectHelpSubscription(
      subscriptions,
      connectRequest.subscriptionId,
      activeSubscriptionId,
    );
    if (target === null) return;
    setActiveItemKey(subscriptionCarouselItemKey(target.id));
    // Internal: the screen opens, no gesture needed. External: NEVER opened
    // from here — a new tab without a tap is a blocked pop-up — so the button
    // is pointed at and the customer's own tap opens it.
    if (door.openWithoutGesture(target) === "highlight" && target.url) {
      setConnectHighlight(target.id);
    }
  }, [activeSubscriptionId, addressPath, addressSearch, allSubsData, door, subscriptions, subsLoading]);

  const connectHighlighted =
    connectHighlight !== null && connectHighlight === activeSubscriptionId;
  useEffect(() => {
    if (!connectHighlighted) return;
    const frame = window.requestAnimationFrame(() => {
      const button = document.querySelector<HTMLElement>("[data-connect-action]");
      button?.scrollIntoView?.({ block: "center", behavior: reduceMotion ? "auto" : "smooth" });
      button?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [connectHighlighted, reduceMotion]);

  const handleConnect = () => {
    setConnectHighlight(null);
    door.openFromTap(activeSubscription);
  };

  // Beside a trial «Купить» converts it (`lib/trial-conversion`), which needs no
  // free slot: the catalogue it opens is what the trial can become.
  const buyLimitReached =
    trialToConvert(allSubsData?.subscriptions) === null && isSubscriptionLimitReached(actionPolicy);

  const handleBuy = () => {
    if (purchasesBlocked) return;
    // At capacity the catalogue still opens: being full is a reason not to BUY,
    // not a reason not to LOOK. The plans page says why above the list and
    // refuses the tap on a plan; the server rejects NEW/ADDITIONAL drafts with
    // SUBSCRIPTION_LIMIT_REACHED all the same.
    navigate("/plans");
  };

  // The device list follows the currently selected subscription card.
  // Devices — scoped to the active subscription so switching cards swaps the
  // device list (each subscription has its own Remnawave profile).
  // Retry policy is the app-wide default (`lib/query-client.ts`, `retry: 1`)
  // — deliberately NOT raised here, so a panel that is already down is not
  // hammered. The failure card below gives the customer an explicit retry.
  const {
    data: devicesData,
    isLoading: devicesLoading,
    isError: devicesFailed,
    isFetching: devicesFetching,
    refetch: refetchDevices,
  } = useQuery({
    queryKey: ["devices", activeSubscriptionId],
    queryFn: () => getSubscriptionDevices(activeSubscriptionId as string),
    enabled: activeSubscriptionId !== null,
    staleTime: 30_000,
  });

  const devicesView = resolveDevicesViewState(devicesData, devicesFailed);
  const devices = devicesView.devices;
  // The card face carries a device slot. On a failed read it must say so:
  // `null` there renders `card.noDevicesYet`, which is the same "you have
  // none" lie the list below used to tell, just smaller.
  const firstDeviceById: Record<string, string | null> =
    activeSubscriptionId !== null
      ? {
          [activeSubscriptionId]: devicesFailed
            ? t("card.devicesUnavailable")
            : devices.length > 0
              ? (devices[0]?.deviceModel ?? devices[0]?.platform ?? null)
              : null,
        }
      : {};

  const handleProvisioningComplete = useCallback(
    (paymentId: string, subscription: Subscription) => {
      completeHandoff(paymentId);
      setActiveItemKey(subscriptionCarouselItemKey(subscription.id));
      void queryClient.invalidateQueries({
        queryKey: subscriptionQueryKeys.actionPolicyRoot,
      });
      void queryClient.invalidateQueries({ queryKey: ["session"] });
    },
    [completeHandoff, queryClient, setActiveItemKey],
  );

  const handleTrialActivated = useCallback(
    (
      subscriptionId: string | undefined,
      knownSubscriptionIds: readonly string[],
    ) => {
      startTrialProvisioning({
        subscriptionId,
        knownSubscriptionIds,
        slotIndex: subscriptions.length,
      });
    },
    [startTrialProvisioning, subscriptions.length],
  );

  return (
    <div className="min-h-full pb-8">
      {/* Header — brand + welcome on the left, quick-action icons on the right */}
      <div ref={header} className="dashboard-header flex items-center justify-between gap-3 px-5 pt-[calc(2.5rem+var(--page-safe-top))] pb-4">
        <div className="flex min-w-0 items-center gap-2.5">
          {branding.logoUrl ? (
            <img
              src={branding.logoUrl}
              alt={branding.brandName}
              className="h-8 w-8 shrink-0 rounded-lg object-contain"
            />
          ) : (
            <ReiwaLogo className="h-8 w-8 shrink-0 text-(--brand-ink)" title={branding.brandName} />
          )}
          <div className="min-w-0 leading-tight">
            <p className="truncate text-sm font-semibold text-[color:var(--brand-foreground)]">
              {branding.brandName}
            </p>
            <p className="truncate text-[11px] tracking-wide text-muted-foreground">
              {t("dashboard.welcome", {
                name:
                  session?.name ||
                  session?.username ||
                  session?.webAccount?.login ||
                  "",
              })}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <div
            className={cn("relative shrink-0", buyDecor.effectClass)}
            style={buyDecor.wrapperStyle}
          >
            {!purchasesBlocked && !buyLimitReached && !reduceMotion && (
              <motion.span
                aria-hidden
                className="pointer-events-none absolute inset-0 rounded-[var(--radius-pill)]"
                style={{ border: "1.5px solid var(--brand-ink)" }}
                initial={{ opacity: 0.5, scale: 1 }}
                animate={{ opacity: 0, scale: 1.75 }}
                transition={{ duration: 1.8, repeat: Infinity, ease: "easeOut" }}
              />
            )}
            <button
              onClick={handleBuy}
              disabled={purchasesBlocked}
              className={cn(
                "relative flex h-9 w-9 items-center justify-center rounded-[var(--radius-pill)] border transition-all disabled:pointer-events-none disabled:opacity-40",
                purchasesBlocked || buyLimitReached
                  ? "border-[color:var(--color-border-soft)] bg-[color:var(--color-surface)] text-[color:var(--brand-muted-foreground)]"
                  : "border-(--brand-ink)/40 bg-(--brand-ink)/15 text-(--brand-ink-text) hover:bg-(--brand-ink)/25",
              )}
              aria-label={t("card.actions.buy")}
              title={buyLimitReached ? subscriptionLimitMessage(t, actionPolicy) : undefined}
            >
              <BuyGlyph className="h-4 w-4" style={buyDecor.glyphStyle} />
            </button>
          </div>
          {known && !restricted && !grouped && shortcuts.map((item) => item === "promo" ? (
                <button
                  key={item}
                  onClick={() => navigate("/promo")}
                  style={{ ...promoGlowStyle, ...promoDecor.wrapperStyle }}
                  className={cn(
                    "relative flex h-9 w-9 items-center justify-center rounded-[var(--radius-pill)] border border-[color:var(--color-border-soft)] bg-[color:var(--color-surface)] text-[color:var(--brand-muted-foreground)] transition-all hover:bg-[color:var(--color-surface-high)] hover:text-[color:var(--brand-foreground)]",
                    promoDecor.effectClass,
                  )}
                  data-motion-action=""
                  aria-label={t("card.actions.promo")}
                >
                  <PromoGlyph className="h-4 w-4" style={promoDecor.glyphStyle} />
                </button>
            ) : extrasReady && (
              <Suspense key={item} fallback={null}><ActivityShortcuts action={item} /></Suspense>
          ))}
          {known && !restricted && grouped && (
            <button type="button" aria-label={t("activity.title")} onClick={() => navigate("/activity")}
              style={shortcuts.includes("promo") ? promoGlowStyle : undefined}
              className="dashboard-activity-link relative inline-flex size-9 items-center justify-center rounded-[var(--radius-pill)] border border-[color:var(--color-border-soft)] bg-[color:var(--color-surface)] text-(--brand-ink-text) transition-colors hover:bg-[color:var(--color-surface-high)]"
              data-motion-action="">
              <Activity aria-hidden className="size-4" />
              {extrasReady && (
                <Suspense fallback={null}><ActivityIndicator actions={shortcuts} /></Suspense>
              )}
            </button>
          )}
          <NotificationBell />
        </div>
      </div>

      {/* Access-mode notice — surfaces non-PUBLIC modes that affect the cabinet. */}
      <div className="px-5 pb-2 empty:hidden">
        <AccessModeBanner modes={["PURCHASE_BLOCKED", "REG_BLOCKED", "INVITED", "RESTRICTED"]} />
      </div>

      {denied || (list.isError && !hasProvisioning && !deleteGuardActive && !hasCarouselItems) ? (
        <ReadFailure
          className="mx-5"
          pending={list.isFetching}
          onRetry={refreshSubscriptions}
        />
      ) : subsLoading ? (
        <SubscriptionListLoading
          key={attempt}
          onRefresh={refreshSubscriptions}
          onRetry={retrySubscriptions}
        />
      ) : hasCarouselItems || deleteGuardActive ? (
        <>
          {/* Subscription card carousel */}
          <div data-tour="subscription-card">
            <SubscriptionCarousel
              items={carouselItems}
              firstDeviceById={firstDeviceById}
              activeItemKey={resolvedActiveItemKey}
              onActiveItemKeyChange={setActiveItemKey}
              onProvisioningComplete={handleProvisioningComplete}
              onDeleteGuardActiveChange={handleDeleteGuardActiveChange}
            />
          </div>

          {/* «Не получилось подключиться?» — between the card and its buttons,
              for the card on screen only. Renders nothing unless the panel
              raised it for that subscription. */}
          <ConnectHelpBanner
            subscription={deleteGuardActive ? null : activeSubscription}
            onConnect={handleConnect}
          />

          {/* Action buttons — actions on the current subscription */}
          <div data-tour="subscription-actions">
            <SubscriptionActions
              subscription={activeSubscription}
              disabled={deleteGuardActive}
              purchasesBlocked={purchasesBlocked}
              restricted={restricted}
              policyCanRenew={activeSubscriptionPolicy?.canRenew}
              policyLifetime={activeSubscriptionPolicy?.lifetime}
              // What connecting means is decided by the door (`connect-door.ts`):
              // the button raises the intent and has no opinion; the switch
              // lives in the catalog the panel owns, and its off position is the
              // rollback — no deploy, one toggle, back to the external page.
              onConnect={handleConnect}
              connectHighlighted={connectHighlighted}
              onUpgrade={() => navigate("/upgrade")}
              onRenew={() => navigate("/renew")}
            />
            {connectHighlighted ? (
              <p role="status" className="sr-only" data-testid="connect-highlight-note">
                {t("connectHelp.tapConnect")}
              </p>
            ) : null}
          </div>

          {list.isError && !hasProvisioning && !deleteGuardActive && (
            <ReadFailure className="mx-5 mt-4" hasData pending={list.isFetching} onRetry={refreshSubscriptions} />
          )}

          {/* Browser push, offered once right after a purchase or a trial.
              Renders nothing unless every condition in the card holds. */}
          <PushPromptCard />

          {/* Devices — scoped to the selected subscription */}
          {activeSubscriptionId && (
            <div className="mt-6 px-5" data-tour="devices-list">
              <DevicesList
                devices={devices}
                isLoading={devicesLoading}
                isError={devicesFailed}
                isRefetching={devicesFetching}
                onRetry={() => {
                  void refetchDevices();
                }}
                disabled={deleteGuardActive}
                subscriptionId={activeSubscriptionId}
                subscriptionUrl={activeSubscription?.url ?? null}
                deviceLimit={activeSubscription?.deviceLimit ?? null}
                trafficLimit={activeSubscription?.trafficLimit ?? null}
                trafficParts={readSubscriptionParts(activeSubscription)}
                canAddDevice={activeSubscription?.status === "ACTIVE"}
                subscriptionName={activeSubscription?.plan?.name ?? null}
              />
            </div>
          )}
        </>
      ) : (
        <>
          <TrialCta
            knownSubscriptionIds={subscriptions.map((subscription) => subscription.id)}
            onActivated={handleTrialActivated}
          />
          <EmptySubscriptionCta onBuy={handleBuy} />
        </>
      )}
    </div>
  );
}

/**
 * Glow style for the promo shortcut based on the user's active discounts.
 * Violet = permanent personal discount, amber = one-time next-purchase
 * discount, split (left violet / right amber) when both are active. Returns
 * `undefined` when no discount is active so the icon keeps its neutral look.
 */
function buildPromoGlowStyle(
  hasPersonal: boolean,
  hasPurchase: boolean,
): CSSProperties | undefined {
  const VIOLET = "168, 85, 247";
  const AMBER = "245, 158, 11";
  if (hasPersonal && hasPurchase) {
    return {
      background: `linear-gradient(90deg, rgba(${VIOLET}, 0.22) 0 50%, rgba(${AMBER}, 0.22) 50% 100%)`,
      borderColor: "transparent",
      color: "#ffffff",
      boxShadow: `-6px 0 16px -3px rgba(${VIOLET}, 0.85), 6px 0 16px -3px rgba(${AMBER}, 0.9)`,
    };
  }
  if (hasPersonal) {
    return {
      background: `rgba(${VIOLET}, 0.16)`,
      borderColor: `rgba(${VIOLET}, 0.55)`,
      color: "#d8b4fe",
      boxShadow: `0 0 16px -2px rgba(${VIOLET}, 0.85)`,
    };
  }
  if (hasPurchase) {
    return {
      background: `rgba(${AMBER}, 0.16)`,
      borderColor: `rgba(${AMBER}, 0.6)`,
      color: "#fcd34d",
      boxShadow: `0 0 16px -2px rgba(${AMBER}, 0.9)`,
    };
  }
  return undefined;
}
