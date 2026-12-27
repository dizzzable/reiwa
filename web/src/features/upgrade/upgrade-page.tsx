import { gatewayRefusal, isGatewayAmountRefusal } from "@/lib/gateway-amount";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { ArrowUpDown, Check } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import {
  activatePromocode,
  createUpgradeCheckout,
  getAllSubscriptions,
  getPartnerInfo,
  getPaymentMethods,
  getPlans,
  getQuote,
  getUpgradeOptions,
  payWithPartnerBalance,
} from "@/lib/api-client";
import type { UpgradePlanOption } from "@/lib/api-client/subscription";
import { TariffCard } from "@/features/plans/tariff-card";
import { findDurationPriceHint, planDurationPoints } from "@/features/plans/duration-price-hint";
import { describeSecondPartTraffic, trafficStrategyKey } from "@/features/plans/plan-traffic-facts";
import { upgradeCardPlan } from "./upgrade-card-plan";
import { describeCarriedAbovePlan } from "./carried-above-plan";
import { describeActiveAddOns } from "./active-add-ons";
import { StadiumButton } from "@/components/ui/stadium-button";
import { TipCard } from "@/components/ui/tip-card";
import { PriceRate } from "@/components/ui/price-rate";
import { PromoInput } from "@/features/purchase/components/promo-input";
import { PartnerBalanceHoldNotice } from "@/features/partner/partner-balance-hold-notice";
import { useBranding } from "@/lib/branding-provider";
import { canPayWithPartnerBalance } from "@/lib/partner-balance-eligibility";
import { balanceHoldRefusalMessage, standingBalanceHold } from "@/lib/partner-balance-hold";
import { readSessionCheckRefusal } from "@/lib/session-check";
import { DEFAULT_PRICE_DISPLAY, showsMonthlyRate } from "@/lib/price-display";
import { useUpgradeStore } from "@/stores/upgrade.store";
import { AutopayConsentNotice, GatewayPicker } from "@/features/purchase/components/gateway-picker";
import {
  autopayRefusalMessage,
  isAutopayDelayChangedRefusal,
  isAutopayNotAvailableRefusal,
  isProviderSubscriptionGateway,
} from "@/lib/autopay-offer";
import { autopayTail } from "@/lib/autopay-delay";
import { formatSavedPaymentMethodTitle } from "@/lib/saved-payment-method-display";
import { SubscriptionSelectCard } from "@/components/subscription/subscription-select-card";
import { StepTransition } from "@/components/ui/step-transition";
import { BackButton } from "@/components/ui/back-button";
import { useAccessMode } from "@/lib/use-access-mode";
import { useOperatorTimeZone } from "@/lib/operator-time-zone";
import { AccessModeBlockedScreen, AccessModePendingScreen } from "@/components/access-mode-banner";
import { startCheckoutRedirect, cn } from "@/lib/utils";
import { savePendingCheckout } from "@/lib/pending-checkout";
import { subscriptionQueryKeys } from "@/lib/subscription-query-keys";
import {
  isPlanUnavailableRefusal,
  isQuoteNotEligibleRefusal,
  notifyPlanUnavailable,
  readUnpricedQuote,
} from "@/features/purchase/plan-unavailable";
import {
  isLifetimeRenewalRefusal,
  isUpgradeClosedForLifetime,
  SUBSCRIPTION_IS_LIFETIME_CODE,
  warnsLifetime,
} from "@/features/renewal/lifetime-renewal";

const CURRENCY_SYMBOLS: Record<string, string> = { RUB: "₽", USD: "$", EUR: "€" };

/** The notice a held partner balance puts under its disabled button. */
const UPGRADE_BALANCE_HOLD_NOTICE_ID = "upgrade-partner-balance-hold";

export default function UpgradePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { step, reset, selectedSubscriptionId, selectedPlan, selectedDurationDays, selectedGateway } =
    useUpgradeStore();
  const { purchasesBlocked, isLoading: accessModePending } = useAccessMode();
  // The review (subscription, target, term, gateway) the panel refused at
  // checkout without a reason. Held here because the checkout step that learns
  // it unmounts on the way back to the review that has to show it.
  const [refusedReviewKey, setRefusedReviewKey] = useState<string | null>(null);
  const reviewKey = [selectedSubscriptionId, selectedPlan?.id, selectedDurationDays, selectedGateway?.id]
    .map(String)
    .join("|");

  useEffect(() => () => reset(), [reset]);

  // A plan change («Сменить тариф», up or down) is a new purchase — blocked under PURCHASE_BLOCKED / RESTRICTED,
  // and waiting while the policy is not known.
  if (accessModePending) {
    return <AccessModePendingScreen />;
  }
  if (purchasesBlocked) {
    return (
      <AccessModeBlockedScreen
        modes={["PURCHASE_BLOCKED", "RESTRICTED"]}
        onBack={() => navigate("/dashboard")}
      />
    );
  }

  return (
    <div className="mx-auto max-w-md pb-24 pt-4">
      <div className="flex items-center gap-3 px-5 pb-4">
        <BackButton fallback="/dashboard" label={t("upgrade.back")} />
        <div className="flex items-center gap-2">
          <ArrowUpDown className="h-5 w-5 text-(--brand-ink)" />
          <h1 className="text-lg font-semibold">{t("upgrade.title")}</h1>
        </div>
      </div>

      {/* `checkout` and `polling` render the same child, so they must share a
          transition key. A changing key remounts it — a fresh `CheckoutStep`
          with a fresh ref latch, which would create a second draft. Today
          that is masked only because `setCheckoutResult` (which sets
          `polling`) and `navigate("/payment-return")` batch into one commit
          and the unmount wins the race; keying them together removes the
          dependency on that ordering. */}
      <StepTransition stepKey={step === "polling" ? "checkout" : step}>
        {step === "subscriptions" && <SelectSubscription />}
        {step === "plan" && <SelectPlan />}
        {step === "duration" && <SelectDuration />}
        {step === "gateway" && <SelectGateway />}
        {step === "review" && <UpgradeReview refused={refusedReviewKey === reviewKey} />}
        {(step === "checkout" || step === "polling") && (
          <CheckoutStep onQuoteRefused={() => setRefusedReviewKey(reviewKey)} />
        )}
      </StepTransition>
    </div>
  );
}

function SelectSubscription() {
  const { t } = useTranslation();
  const { selectedSubscriptionId, selectSubscription } = useUpgradeStore();

  const { data, isLoading } = useQuery({
    queryKey: subscriptionQueryKeys.all,
    queryFn: getAllSubscriptions,
    staleTime: 60_000,
  });

  // EXPIRED is upgrade-eligible on the backend (only DELETED is excluded) —
  // an expired subscription is exactly the case a user wants to upgrade out
  // of. DISABLED stays excluded: that's an admin-toggled freeze, not
  // something the user should route around via upgrade.
  const candidates = (data?.subscriptions ?? []).filter(
    (s) => s.status === "ACTIVE" || s.status === "LIMITED" || s.status === "EXPIRED",
  );
  // A subscription with no end date is not upgraded by a purchase
  // (`features/renewal/lifetime-renewal.ts`): left out, and the page says why.
  // One the list shows with the VPN panel's date is caught by its options.
  const active = candidates.filter((s) => !isUpgradeClosedForLifetime(s));
  const lifetimeLeftOut = candidates.length > active.length;

  useEffect(() => {
    if (!isLoading && active.length === 1 && selectedSubscriptionId === null) {
      selectSubscription(active[0]!.id);
    }
  }, [isLoading, active, selectedSubscriptionId, selectSubscription]);

  if (isLoading) {
    return (
      <div className="px-5 space-y-2">
        {[1, 2].map((i) => (
          <div key={i} className="theme-skeleton h-20 animate-pulse rounded-2xl" />
        ))}
      </div>
    );
  }

  if (active.length === 0) {
    return (
      <div className="px-5">
        <TipCard tone="info">{t(lifetimeLeftOut ? "upgrade.lifetime" : "upgrade.noneUpgradeable")}</TipCard>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <p className="px-5 text-sm text-[color:var(--brand-muted-foreground)]">{t("upgrade.selectSubtitle")}</p>
      <div className="px-5 space-y-2">
        {active.map((sub, index) => (
          <SubscriptionSelectCard
            key={sub.id}
            subscription={sub}
            selected={sub.id === selectedSubscriptionId}
            onSelect={() => selectSubscription(sub.id)}
            control="radio"
            index={index}
            subtitle={sub.plan?.name ?? undefined}
          />
        ))}
      </div>
      {lifetimeLeftOut && (
        <div className="px-5">
          <TipCard tone="info">{t("upgrade.lifetime")}</TipCard>
        </div>
      )}
    </div>
  );
}

function SelectPlan() {
  const { t } = useTranslation();
  const { selectedSubscriptionId, selectPlan, setStep } = useUpgradeStore();

  const { data, isLoading } = useQuery({
    queryKey: ["upgrade-options", selectedSubscriptionId],
    queryFn: () => getUpgradeOptions(selectedSubscriptionId!),
    enabled: !!selectedSubscriptionId,
  });
  // The cards «Тарифы» and renewal draw, from the same catalog query they hold
  // (same key, same freshness). An upgrade option carries only what this flow
  // needs — no icon, description, prices or card look — so each is drawn as
  // its catalog plan; see `upgradeCardPlan`.
  const { data: catalog, isLoading: catalogLoading } = useQuery({
    queryKey: ["plans"],
    queryFn: getPlans,
    staleTime: 300_000,
  });

  if (isLoading || catalogLoading) {
    return (
      <div className="px-5 space-y-3">
        {[1, 2].map((i) => (
          <div key={i} className="theme-skeleton h-[150px] animate-pulse rounded-card" />
        ))}
      </div>
    );
  }

  const plans = data?.plans ?? [];
  if (plans.length === 0) {
    return (
      <div className="px-5 space-y-3">
        {/* The panel closes an upgrade of a subscription with no end date and
            says so in its warnings — the one word for a subscription the list
            showed with the VPN panel's date. */}
        <TipCard tone="info">{t(warnsLifetime(data?.warnings) ? "upgrade.lifetime" : "upgrade.noTargets")}</TipCard>
        <StadiumButton fullWidth variant="ghost" onClick={() => setStep("subscriptions")}>
          {t("upgrade.back")}
        </StadiumButton>
      </div>
    );
  }

  const catalogById = new Map((catalog ?? []).map((plan) => [String(plan.id), plan]));

  return (
    <div className="space-y-3">
      <h2 className="px-5 text-base font-semibold">{t("upgrade.choosePlan")}</h2>
      <div className="px-5 space-y-3">
        {plans.map((option, idx) => {
          const cardPlan = upgradeCardPlan(option, catalogById.get(String(option.id)));
          return cardPlan ? (
            <TariffCard key={option.id} plan={cardPlan} index={idx} onClick={() => selectPlan(option)} />
          ) : (
            <button
              key={option.id}
              onClick={() => selectPlan(option)}
              className="w-full glass-card flex items-center justify-between gap-3 p-4 text-left transition-all hover:border-(--brand-ink)/30 active:scale-[0.98]"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-[color:var(--brand-foreground)]">{option.name}</p>
                <p className="text-xs text-[color:var(--brand-muted-foreground)]">
                  {option.deviceLimit} {t("upgrade.devices")} ·{" "}
                  {option.trafficLimit === null
                    ? t("upgrade.unlimited")
                    : `${option.trafficLimit} ${t("upgrade.gb")}`}
                </p>
              </div>
              <Check className="h-4 w-4 shrink-0 text-[color:var(--brand-muted-foreground)]" />
            </button>
          );
        })}
      </div>
      <div className="px-5">
        <StadiumButton fullWidth variant="ghost" onClick={() => setStep("subscriptions")}>
          {t("upgrade.back")}
        </StadiumButton>
      </div>
    </div>
  );
}

function SelectDuration() {
  const { t } = useTranslation();
  const { selectedPlan, selectedDurationDays, selectDuration, setStep } = useUpgradeStore();
  const { defaultCurrency } = useBranding();
  // «Цены в кабинете»: with EMR on, a term is chosen by its monthly rate.
  const priceDisplay = useBranding().priceDisplay ?? DEFAULT_PRICE_DISPLAY;
  const durations = selectedPlan?.durations ?? [];
  // The catalogue the plan step drew its cards from (same key, already cached):
  // it carries the price of every term and the points each one earns, so a term
  // can be picked by what it costs instead of by its day count alone.
  const { data: catalog } = useQuery({
    queryKey: ["plans"],
    queryFn: getPlans,
    staleTime: 300_000,
  });

  // Only while no term is chosen. Back from the gateway step keeps the choice,
  // and re-advancing then made that Back a no-op. Picking a plan clears the
  // term, so arriving forward still skips a single-term step.
  useEffect(() => {
    if (durations.length === 1 && selectedDurationDays === null) {
      selectDuration(durations[0]!.days);
    }
  }, [durations, selectDuration, selectedDurationDays]);

  if (durations.length === 0) {
    return (
      <div className="px-5 space-y-3">
        <TipCard tone="danger">{t("upgrade.priceError")}</TipCard>
        <StadiumButton fullWidth variant="ghost" onClick={() => setStep("plan")}>
          {t("upgrade.back")}
        </StadiumButton>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <h2 className="px-5 text-base font-semibold">{t("upgrade.chooseDuration")}</h2>
      <div className="px-5 grid grid-cols-2 gap-3">
        {durations.map((d) => {
          // What this term costs and what it earns, from the catalog. `null`
          // means the catalog cannot price it (a withdrawn target, no price in
          // any offered currency) and the button says only the day count, as it
          // always did.
          const hint = findDurationPriceHint(catalog, selectedPlan?.id, d.days, defaultCurrency);
          return (
            <button
              key={d.id}
              onClick={() => selectDuration(d.days)}
              className="glass-card p-4 text-center transition-all hover:border-(--brand-ink)/30 active:scale-[0.97]"
            >
              <span className="text-sm font-medium text-[color:var(--brand-foreground)]">
                {t("purchase.duration.days", { count: d.days })}
              </span>
              {hint !== null && (
                <span className="mt-1 flex flex-col items-center gap-0.5">
                  <PriceRate
                    amount={hint.amount}
                    days={d.days}
                    currency={hint.currency}
                    display={priceDisplay}
                    size="sm"
                  />
                  {hint.cashbackPoints > 0 && (
                    <span className="rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300 ring-1 ring-amber-400/30">
                      {t("purchase.duration.cashback", { count: hint.cashbackPoints })}
                    </span>
                  )}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className="px-5">
        <StadiumButton fullWidth variant="ghost" onClick={() => setStep("plan")}>
          {t("upgrade.back")}
        </StadiumButton>
      </div>
    </div>
  );
}

function SelectGateway() {
  const { t } = useTranslation();
  const {
    selectedPlan,
    selectedDurationDays,
    selectedGateway,
    selectedSavedPaymentMethodId,
    selectGateway,
    selectSavedPaymentMethod,
    setStep,
  } = useUpgradeStore();
  // The target's prices per gateway, from the catalogue the plan step drew its
  // cards from (same key): whether a provider can repeat this sum for this term
  // is read off them. A target the catalogue does not list is offered the
  // ordinary payment and ЮKassa's option only.
  const { data: catalog } = useQuery({
    queryKey: ["plans"],
    queryFn: getPlans,
    staleTime: 300_000,
  });
  const duration = catalog
    ?.find((plan) => String(plan.id) === String(selectedPlan?.id))
    ?.durations.find((candidate) => candidate.days === selectedDurationDays);

  return (
    <div className="space-y-3">
      <GatewayPicker
        // A plan change is paid every way a purchase is, «для автоматического
        // списания» included: its later charges renew this subscription on the
        // new plan (the owner, 15.10.2026).
        purchase={
          selectedDurationDays === null
            ? null
            : {
                durationDays: selectedDurationDays,
                priceFor: (gatewayType) => duration?.prices.find((price) => price.gatewayType === gatewayType),
                // Never a trial: the panel offers none as a target (`getTransitionPlans`).
                isTrial: false,
              }
        }
        selectedGateway={selectedGateway}
        selectedSavedPaymentMethodId={selectedSavedPaymentMethodId}
        onSelect={selectGateway}
        onSelectSaved={(gateway, methodId) => {
          selectGateway(gateway);
          selectSavedPaymentMethod(methodId);
        }}
        // Only while no gateway is chosen. Back from the review keeps the choice,
        // and re-advancing bounced the subscriber straight into the review they
        // were leaving — with a price error there, Back could never get out. This
        // store records no navigation direction; a gateway still chosen is what
        // marks the way back in. And not before the prices are read: until then
        // a lone gateway's «для автоматического списания» is not known to exist.
        autoSelect={selectedGateway === null && catalog !== undefined}
      />
      <div className="px-5">
        <StadiumButton fullWidth variant="ghost" onClick={() => setStep("duration")}>
          {t("upgrade.back")}
        </StadiumButton>
      </div>
    </div>
  );
}

/**
 * Leaves an upgrade whose target is no longer offered: says so and returns to
 * the target list, reset rather than invalidated so the withdrawn plan is not
 * rendered while it refetches. Re-selecting the subscription is the store's own
 * way onto that step with the stale term and gateway cleared.
 */
function useLeaveWithdrawnTarget(): () => void {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { selectedSubscriptionId, selectSubscription, reset } = useUpgradeStore();
  return () => {
    notifyPlanUnavailable(t);
    void queryClient.resetQueries({ queryKey: ["upgrade-options"] });
    const subscriptionId = selectedSubscriptionId;
    reset();
    if (subscriptionId !== null) selectSubscription(subscriptionId);
  };
}

/**
 * Exported for `web/test/upgrade-review-commerce.test.tsx`: this step is the
 * whole of what a plan change confirms, and reaching it through `UpgradePage`
 * would mean standing up the wizard's store, the access-mode gate, react-query
 * and the checkout chain to assert one discount row. Same precedent as
 * `SelectDuration` in the purchase page.
 */
export function UpgradeReview({ refused }: { readonly refused: boolean }) {
  const { t, i18n } = useTranslation();
  const dateZone = useOperatorTimeZone();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const priceDisplay = useBranding().priceDisplay ?? DEFAULT_PRICE_DISPLAY;
  const {
    selectedSubscriptionId,
    selectedPlan,
    selectedDurationDays,
    selectedGateway,
    selectedSavedPaymentMethodId,
    setStep,
    reset,
  } = useUpgradeStore();
  // The catalogue, for the facts a quote does not carry: how the new plan's
  // traffic is counted, what its second part holds, and the points this change
  // earns. Same key as the plan step, so this is the list already in hand.
  const { data: catalog } = useQuery({
    queryKey: ["plans"],
    queryFn: getPlans,
    staleTime: 300_000,
  });
  const catalogPlan = catalog?.find((plan) => String(plan.id) === String(selectedPlan?.id));
  const { data: paymentMethodsData } = useQuery({
    queryKey: ["payment-methods"],
    queryFn: getPaymentMethods,
    enabled: selectedGateway?.id === "YOOKASSA" && !!selectedSavedPaymentMethodId,
    staleTime: 15_000,
    retry: false,
  });
  const savedMethod = paymentMethodsData?.methods.find((method) => method.id === selectedSavedPaymentMethodId);

  const { data: quote, isLoading, error } = useQuery({
    queryKey: [
      "upgrade-quote",
      selectedSubscriptionId,
      selectedPlan?.id,
      selectedDurationDays,
      selectedGateway?.id,
    ],
    queryFn: () =>
      getQuote(
        selectedPlan!.id,
        selectedDurationDays!,
        selectedGateway!.id,
        "UPGRADE",
        selectedSubscriptionId!,
      ),
    enabled:
      !!selectedSubscriptionId && !!selectedPlan && !!selectedDurationDays && !!selectedGateway,
  });

  // A target withdrawn before the review was priced is answered like the
  // checkout refusal below. Upgrade targets are never trials, and the quote
  // leads with its informational UPGRADE_RESETS_EXPIRY, so the whole warning
  // list is read. Told "try a different payment method" instead, Back led
  // through the gateway and term steps to a list still offering the target.
  const unpriced =
    !isLoading &&
    !error &&
    quote !== undefined &&
    (quote.warning !== undefined || typeof quote.finalPrice !== "number");
  // A subscription with no end date is not upgraded by a purchase: the panel
  // says so first, ahead of the PLAN_NOT_AVAILABLE a closed upgrade also
  // carries — which must not read as a withdrawn plan.
  const lifetime =
    unpriced &&
    (quote?.warning === SUBSCRIPTION_IS_LIFETIME_CODE ||
      warnsLifetime((quote as { readonly warnings?: unknown } | undefined)?.warnings));
  const withdrawn = unpriced && !lifetime && readUnpricedQuote(quote, false)?.kind === "withdrawn";
  const leaveWithdrawnTarget = useLeaveWithdrawnTarget();
  // StrictMode runs a mount effect twice, and a cached answer arrives on mount.
  const leftWithdrawnTarget = useRef(false);
  useEffect(() => {
    if (!withdrawn || leftWithdrawnTarget.current) return;
    leftWithdrawnTarget.current = true;
    leaveWithdrawnTarget();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [withdrawn]);

  // A partner can pay for a plan change from the balance, exactly as for a
  // purchase and a renewal: the panel takes an UPGRADE through the same gate.
  // The button is offered on the same terms those two screens use — an active
  // partner, payments enabled, the balance in this quote's currency, and enough
  // of it — so it is never a press the panel would refuse.
  const { data: partner } = useQuery({
    queryKey: ["partner", "info"],
    queryFn: getPartnerInfo,
    staleTime: 60_000,
  });
  const balanceHold = standingBalanceHold(partner?.balanceHold);
  const balanceMutation = useMutation({
    mutationFn: () =>
      payWithPartnerBalance({
        purchaseType: "UPGRADE",
        planId: String(selectedPlan!.id),
        durationDays: selectedDurationDays!,
        subscriptionId: selectedSubscriptionId!,
      }),
    onSuccess: () => {
      toast.success(t("upgrade.balancePaid"));
      void queryClient.invalidateQueries({ queryKey: subscriptionQueryKeys.all });
      void queryClient.invalidateQueries({ queryKey: ["partner", "info"] });
      // The plan change is done: there is no new subscription to wait for and
      // no payment page to poll.
      reset();
      navigate("/dashboard", { replace: true });
    },
    onError: (err) => {
      // Signed out elsewhere, or the panel could not say: nothing was paid.
      const sessionRefusal = readSessionCheckRefusal(err);
      if (sessionRefusal !== null) {
        if (sessionRefusal === "unavailable") toast.error(t("auth.sessionCheckUnavailable"));
        return;
      }
      // The balance went on hold after this page read the partner info: say so,
      // and re-read it so the notice under the button takes over.
      const holdMessage = balanceHoldRefusalMessage(
        err,
        t,
        partner?.balanceHold?.timezone ?? null,
        i18n.language,
      );
      if (holdMessage !== null) {
        toast.error(holdMessage);
        void queryClient.invalidateQueries({ queryKey: ["partner", "info"] });
        return;
      }
      // A subscription with no end date is not changed by a payment, from the
      // balance either; nothing left it.
      if (isLifetimeRenewalRefusal(err)) {
        toast.error(t("upgrade.lifetime"));
        void queryClient.invalidateQueries({ queryKey: subscriptionQueryKeys.all });
        reset();
        return;
      }
      toast.error(t("upgrade.balanceError"));
    },
  });

  if (isLoading || withdrawn) {
    return (
      <div className="flex h-48 items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-(--brand-ink) border-t-transparent" />
      </div>
    );
  }

  if (lifetime) {
    return (
      <div className="px-5 space-y-3">
        <TipCard tone="info">{t("upgrade.lifetime")}</TipCard>
        <StadiumButton fullWidth variant="secondary" onClick={() => setStep("subscriptions")}>
          {t("upgrade.back")}
        </StadiumButton>
      </div>
    );
  }

  if (error || !quote || quote.warning || typeof quote.finalPrice !== "number") {
    return (
      <div className="px-5 space-y-3">
        <TipCard tone="danger">{t("upgrade.priceError")}</TipCard>
        <StadiumButton fullWidth variant="secondary" onClick={() => setStep("gateway")}>
          {t("upgrade.back")}
        </StadiumButton>
      </div>
    );
  }

  const symbol = CURRENCY_SYMBOLS[quote.currency] ?? "";
  const amountProblem = gatewayRefusal(t, selectedGateway?.amountLimits, quote.finalPrice, quote.currency);
  const carriedLine = describeCarriedAbovePlan(quote.carriedAbovePlan, selectedPlan, t);
  // The live add-ons, each until its own date (never past the new end), on the
  // operator's calendar. Kept apart from «Сверх тарифа», which the panel sends
  // without them.
  const addOnsLine = describeActiveAddOns(quote.activeAddOns, selectedPlan, t, dateZone);
  // Days the old plan's paid remainder adds to the new term, as the panel
  // estimated them; it counts again at payment. With none — 0, or a panel older
  // than the field — the review says exactly what it always said.
  const paidRemainderDays =
    typeof quote.paidRemainderDays === "number" && quote.paidRemainderDays > 0 ? quote.paidRemainderDays : 0;
  // The two facts about the new plan the quote does not carry.
  const trafficStrategy = trafficStrategyKey(catalogPlan?.trafficLimitStrategy);
  const secondPartTraffic = describeSecondPartTraffic(catalogPlan?.secondPart, t);
  // Points this change earns. The catalogue computes them with the very rule the
  // panel credits with, so this is the amount that will be added and not an
  // estimate; `0` (an older panel, cashback off, a partner) prints no line.
  const expectedPoints = planDurationPoints(catalog, selectedPlan?.id, quote.durationDays);
  // «Цены в кабинете»: with EMR on, the total is the monthly rate of this term.
  const rateShown = priceDisplay.emr && showsMonthlyRate(quote.durationDays);
  const balanceEligible = canPayWithPartnerBalance(partner, quote.finalPrice, quote.currency);
  return (
    <div className="px-5 space-y-4">
      <h2 className="text-base font-semibold">{t("upgrade.reviewTitle")}</h2>
      <div className="glass-card divide-y divide-white/6 overflow-hidden">
        <Row label={t("upgrade.newPlan")} value={quote.planName} />
        <Row
          label={t("purchase.quote.duration")}
          value={t("purchase.duration.days", { count: quote.durationDays })}
        />
        {trafficStrategy !== null && (
          <Row label={t("purchase.quote.trafficReset")} value={t(trafficStrategy)} />
        )}
        {secondPartTraffic !== null && (
          <Row label={t("purchase.quote.secondPart")} value={secondPartTraffic} />
        )}
        <Row label={t("purchase.quote.method")} value={selectedGateway?.label ?? "—"} />
        {savedMethod && (
          <Row label={t("purchase.quote.savedMethod")} value={formatSavedPaymentMethodTitle(savedMethod, t)} />
        )}
        {/* The discount the panel priced with. A plan change is priced like any
            other purchase, and the BFF has always sent these two — the review
            just never read them, so a promo code that worked elsewhere showed
            no trace of itself here. */}
        {quote.discountPercent > 0 && (
          <Row label={t("upgrade.discount")} value={`−${quote.discountPercent}%`} accent="text-emerald-400" />
        )}
        {quote.discountPercent > 0 && quote.basePrice > quote.finalPrice && (
          <Row
            label={t("upgrade.basePrice")}
            value={`${symbol}${quote.basePrice.toFixed(2)} ${quote.currency}`}
            strike
          />
        )}
        {expectedPoints > 0 && (
          <Row
            label={t("upgrade.cashback")}
            value={t("purchase.duration.cashback", { count: expectedPoints })}
          />
        )}
        <div className="flex items-center justify-between px-4 py-3.5">
          <span className="font-semibold">{t("upgrade.total")}</span>
          {rateShown ? (
            <span className="flex flex-col items-end">
              <PriceRate
                amount={quote.finalPrice}
                days={quote.durationDays}
                currency={quote.currency}
                display={priceDisplay}
                className="justify-end text-lg font-bold text-(--brand-ink-text)"
              />
              <span className="text-[11px] opacity-[0.60]">{quote.currency}</span>
            </span>
          ) : (
            <span className="text-lg font-bold text-(--brand-ink-text)">
              {symbol}
              {quote.finalPrice.toFixed(2)} {quote.currency}
            </span>
          )}
        </div>
      </div>
      <TipCard tone="info">
        {paidRemainderDays > 0 ? t("upgrade.resetsExpiryWithRemainder") : t("upgrade.resetsExpiry")}
      </TipCard>
      {paidRemainderDays > 0 && (
        <TipCard tone="info">{t("upgrade.paidRemainder", { days: paidRemainderDays })}</TipCard>
      )}
      {carriedLine !== null && <TipCard tone="info">{carriedLine}</TipCard>}
      {addOnsLine !== null && <TipCard tone="info">{addOnsLine}</TipCard>}
      {/* A promo code on a plan change: the panel prices UPGRADE through the
          same discount path as a purchase, so the field belongs here too — and
          it drives the panel's own steps (which subscription, create one). */}
      <PromoInput
        onPromoApplied={(code) => {
          if (code) {
            void queryClient.invalidateQueries({ queryKey: ["upgrade-quote"] });
          }
        }}
        activate={activatePromocode}
      />
      {/* What «для автоматического списания» agrees to: the new plan's price,
          every term, from now on. */}
      <AutopayConsentNotice
        gateway={selectedGateway}
        savedPaymentMethodId={selectedSavedPaymentMethodId}
        amount={quote.finalPrice}
        currency={quote.currency}
        durationDays={quote.durationDays}
      />
      {/* Refused at checkout without a reason, yet priced again: not a
          withdrawn target, and not something another press of Pay changes. */}
      {amountProblem && <TipCard tone="danger" role="alert">{amountProblem}</TipCard>}
      {refused && <TipCard tone="danger">{t("purchase.checkout.notAccepted")}</TipCard>}
      {!refused && (
        <StadiumButton
          fullWidth
          size="lg"
          glow
          icon={<Check className="h-5 w-5" />}
          disabled={!!amountProblem || balanceMutation.isPending || balanceMutation.isSuccess}
          onClick={() => setStep("checkout")}
        >
          {t("upgrade.pay")}
        </StadiumButton>
      )}
      {/* One plan change, one payment: the balance pays in place with this
          review still on screen, so Pay takes no tap while that is out or done.
          On hold after a password recovery it is still offered — without a
          press — and the notice under it says for how long and why. */}
      {!refused && balanceEligible && partner && (
        <>
          <StadiumButton
            fullWidth
            variant="secondary"
            loading={balanceMutation.isPending}
            disabled={balanceMutation.isSuccess || balanceHold !== null}
            aria-describedby={balanceHold ? UPGRADE_BALANCE_HOLD_NOTICE_ID : undefined}
            onClick={() => balanceMutation.mutate()}
          >
            {t("upgrade.payWithBalance", {
              amount: (partner.balance / 100).toFixed(2),
              currency: partner.balanceCurrency,
            })}
          </StadiumButton>
          {balanceHold && (
            <PartnerBalanceHoldNotice hold={balanceHold} id={UPGRADE_BALANCE_HOLD_NOTICE_ID} />
          )}
        </>
      )}
      <StadiumButton fullWidth variant="ghost" onClick={() => setStep("gateway")}>
        {t("upgrade.change")}
      </StadiumButton>
    </div>
  );
}

function Row({
  label,
  value,
  accent,
  strike,
}: {
  label: string;
  value: string;
  /** Tailwind text colour for the value, e.g. the discount's green. */
  accent?: string;
  /** The value is a price that no longer applies — struck through. */
  strike?: boolean;
}) {
  return (
    <div className="flex items-center justify-between px-4 py-3 text-sm">
      <span className="text-[color:var(--brand-muted-foreground)]">{label}</span>
      <span className={cn("font-medium", accent, strike && "line-through opacity-[0.55]")}>{value}</span>
    </div>
  );
}

function CheckoutStep({ onQuoteRefused }: { readonly onQuoteRefused: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const {
    selectedSubscriptionId,
    selectedPlan,
    selectedDurationDays,
    selectedGateway,
    selectedSavedPaymentMethodId,
    savePaymentMethodConsent,
    setCheckoutResult,
    setStep,
    reset,
  } = useUpgradeStore();
  const queryClient = useQueryClient();
  const leaveWithdrawnTarget = useLeaveWithdrawnTarget();

  const mutation = useMutation({
    mutationFn: () => {
      const interactiveYookassa = selectedGateway?.id === "YOOKASSA" && !selectedSavedPaymentMethodId;
      // On Platega, RollyPay and Antilopay «для автоматического списания» is a
      // subscription the provider runs, and this consent is what tells the panel
      // to make one instead of a one-off payment; its later charges renew this
      // subscription on the new plan. The payer's method (Antilopay: a card or
      // SBP) and the delay they were shown ride along, as on a purchase.
      const providerSubscription =
        selectedGateway?.autopay === true && isProviderSubscriptionGateway(selectedGateway.id);
      const autopay = autopayTail(
        providerSubscription ? selectedGateway?.autopayMethod : undefined,
        selectedGateway?.autopayDelay,
      );
      return createUpgradeCheckout(
        selectedPlan!.id,
        selectedDurationDays!,
        selectedGateway!.id,
        selectedSubscriptionId!,
        selectedSavedPaymentMethodId,
        interactiveYookassa ? savePaymentMethodConsent : undefined,
        interactiveYookassa ? savePaymentMethodConsent : providerSubscription ? true : undefined,
        ...autopay,
      );
    },
    onSuccess: (result) => {
      setCheckoutResult(result.paymentId, result.checkoutUrl ?? null);
      // Stash the URL first: `startCheckoutRedirect` cannot navigate inside a
      // Telegram Mini App (no gesture on this path), so the buyer finishes from
      // the button on the return page — and that button needs this URL.
      savePendingCheckout(result.paymentId, result.checkoutUrl ?? null, { returnTo: "/upgrade" });
      if (result.checkoutUrl) startCheckoutRedirect(result.checkoutUrl);
      navigate(`/payment-return?paymentId=${result.paymentId}`, { replace: true });
    },
    onError: (err) => {
      if (isGatewayAmountRefusal(err)) {
        toast.error(t("purchase.gateway.amountChanged"));
        void queryClient.invalidateQueries({ queryKey: ["gateways"] });
        setStep("gateway");
        return;
      }
      if (isLifetimeRenewalRefusal(err)) {
        // The subscription has no end date (since the list loaded, or the list
        // showed the VPN panel's date), so no purchase changes its plan;
        // nothing was charged. Say so and start over from a fresh list.
        toast.error(t("upgrade.lifetime"));
        void queryClient.invalidateQueries({ queryKey: subscriptionQueryKeys.all });
        void queryClient.resetQueries({ queryKey: ["upgrade-options"] });
        reset();
        return;
      }
      if (isAutopayNotAvailableRefusal(err)) {
        // Nothing was created. Back to the review, where «Изменить» leads to the
        // ordinary payment — or, when the delay of the first charge the customer
        // was shown is no longer given, to the payment step read anew.
        const refusal = autopayRefusalMessage(err);
        toast.error(t(refusal.key, refusal.values));
        if (isAutopayDelayChangedRefusal(err)) {
          void queryClient.invalidateQueries({ queryKey: ["gateways"] });
          setStep("gateway");
          return;
        }
        setStep("review");
        return;
      }
      if (isPlanUnavailableRefusal(err)) {
        // The target plan was withdrawn after it was picked; nothing was
        // charged. The review can only fail the same way again, so go back to
        // the target list instead.
        leaveWithdrawnTarget();
        return;
      }
      if (isQuoteNotEligibleRefusal(err)) {
        // Refused without a reason; nothing was charged. From a panel that
        // predates PAYMENT_DRAFT_PLAN_NOT_AVAILABLE this may still be a
        // withdrawn target, so the review is re-priced (reset, so it cannot
        // decide on the refused copy) and its fresh answer tells which. If it
        // prices the same review again, this review is marked so Pay is not
        // offered a second time.
        onQuoteRefused();
        void queryClient.resetQueries({ queryKey: ["upgrade-quote"] });
        setStep("review");
        return;
      }
      // Return to review (not a stuck spinner) so the user can retry.
      toast.error(t("upgrade.checkoutError"));
      setStep("review");
    },
  });

  // A ref, not the mutation flags: StrictMode runs setup → cleanup → setup
  // with no re-render in between, and React Query publishes state through a
  // `setTimeout`, so the second setup still reads `isPending: false` and fires
  // a second draft (two `savePendingCheckout` + `startCheckoutRedirect` +
  // `navigate` runs). Refs survive the simulated remount; this latch does not.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    mutation.mutate();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="flex h-48 flex-col items-center justify-center gap-4">
      <div className="h-10 w-10 animate-spin rounded-full border-2 border-(--brand-ink) border-t-transparent" />
      <p className="text-sm text-[color:var(--brand-muted-foreground)]">{t("upgrade.creating")}</p>
    </div>
  );
}
