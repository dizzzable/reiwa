/**
 * AddOnsPage — full-screen add-on purchase wizard.
 * ────────────────────────────────────────────────
 * Replaces the old centered modal so buying extra traffic / devices reads like
 * the renewal flow:
 *   1. Pick the target subscription (skipped when the user has only one).
 *   2. Pick an add-on applicable to that subscription's plan.
 *   3. Pick a payment gateway (skipped for free add-ons — applied instantly),
 *      or the partner balance when it covers the price.
 *   4. Checkout → provider redirect, or instant success for free add-ons and
 *      for a purchase paid from the partner balance.
 */
import { gatewayRefusal } from "@/lib/gateway-amount";
import { useEffect, useId, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router";
import { Gauge, Plus, RotateCcw, Smartphone, Wallet } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import {
  claimFreeTrafficReset,
  getAllSubscriptions,
  getEnabledGateways,
  getPartnerInfo,
  getSubscriptionAddOns,
  payAddOnWithPartnerBalance,
  purchaseAddOn,
  type AddOnTargetPart,
  type EligibleAddOn,
} from "@/lib/api-client";
import { StadiumButton } from "@/components/ui/stadium-button";
import { TipCard } from "@/components/ui/tip-card";
import { GatewayIcon } from "@/components/ui/gateway-icon";
import { gatewayCaption, gatewayLabel } from "@/lib/gateway-display";
import { SubscriptionSelectCard } from "@/components/subscription/subscription-select-card";
import { StepTransition } from "@/components/ui/step-transition";
import { cn, startCheckoutRedirect } from "@/lib/utils";
import { savePendingCheckout } from "@/lib/pending-checkout";
import { BackButton } from "@/components/ui/back-button";
import { useBranding } from "@/lib/branding-provider";
import { customIconId, isEmojiIcon, resolveBuiltInIcon } from "@/features/plans/plan-icons";
import { CustomIconView } from "@/components/ui/custom-icon-view";
import { EmojiText } from "@/components/ui/emoji-text";
import { useAddOnStore } from "@/stores/addons.store";
import { useAccessMode } from "@/lib/use-access-mode";
import { AccessModeBlockedScreen, AccessModePendingScreen } from "@/components/access-mode-banner";
import { subscriptionQueryKeys } from "@/lib/subscription-query-keys";
import {
  freeResetsLeftAfter,
  isFreeResetTraffic,
  resolveAddOnPickPath,
} from "@/features/addons/reset-traffic-policy";
import { describeAddOnEnd, describeResetSoon } from "@/features/addons/add-on-end";
import { pickAddOnPrice } from "@/features/addons/addon-price";
import {
  answerAddOnPurchaseFailure,
  readFreeResetPartRefusal,
  type AddOnPurchaseReread,
} from "@/features/addons/purchase-refusal";
import {
  decideTargetPart,
  isTargetPartSettled,
  targetPartLabel,
  targetPartToSend,
} from "@/features/addons/target-part";
import { PLATFORM_POLICY_QUERY_KEY } from "@/lib/platform-policy-query-key";
import { answerBalanceAddOnFailure, balancePriceFor, PARTNER_BALANCE_METHOD } from "@/features/addons/balance-payment";
import { PartnerBalanceHoldNotice } from "@/features/partner/partner-balance-hold-notice";
import { balanceHoldRefusalMessage, standingBalanceHold } from "@/lib/partner-balance-hold";
import { readSessionCheckRefusal } from "@/lib/session-check";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: "$",
  RUB: "₽",
  USDT: "$",
  TON: "TON",
  XTR: "⭐",
};

/**
 * Formats a decimal price string in the given currency. Falls back to the
 * currency CODE (not an empty string) for unknown currencies so the amount is
 * never shown without a unit, and guards malformed decimals against `NaN`.
 */
function formatPrice(price: string, currency: string): string {
  const n = Number(price);
  const amount = Number.isFinite(n) ? n.toFixed(2) : price;
  const symbol = CURRENCY_SYMBOLS[currency];
  return symbol !== undefined ? `${symbol}${amount}` : `${amount} ${currency}`;
}

/** The add-on has a price row in the gateway's currency (paid or free). */
function hasPriceForCurrency(addOn: EligibleAddOn, currency: string): boolean {
  return addOn.prices.some((p) => p.currency === currency);
}

/**
 * A gateway is offerable for this add-on only when (a) it is channel-
 * compatible — Telegram Stars is TMA-only, the backend rejects it on web — and
 * (b) the add-on carries a price in the gateway's currency. This stops the
 * "pick a gateway, then a late backend `no price` / channel error" trap.
 */
function isGatewayOfferable(
  gw: { type: string; currency: string },
  addOn: EligibleAddOn | null,
  isTma: boolean,
): boolean {
  if (gw.type === "TELEGRAM_STARS" && !isTma) return false;
  if (addOn === null) return true;
  return hasPriceForCurrency(addOn, gw.currency);
}

/** All configured prices are zero → the add-on is granted without a checkout. */
function isFree(addOn: EligibleAddOn): boolean {
  return addOn.prices.length > 0 && addOn.prices.every((p) => Number(p.price) === 0);
}

/**
 * The queries a refused purchase reads again (`purchase-refusal.ts`), by the
 * keys this page's steps read them under — prefixes, so every subscription's
 * add-on list and every subscription query is covered.
 */
const REREAD_QUERY_KEYS: Readonly<Record<AddOnPurchaseReread, readonly unknown[]>> = {
  eligibility: ["add-ons-eligibility"],
  gateways: ["gateways"],
  subscriptions: subscriptionQueryKeys.root,
  policy: PLATFORM_POLICY_QUERY_KEY,
  partner: ["partner", "info"],
};

const ADDON_BALANCE_HOLD_NOTICE_ID = "addon-partner-balance-hold";



export default function AddOnsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { step, reset, selectedSubscriptionId, selectSubscription } = useAddOnStore();
  const { purchasesBlocked, isLoading: accessModePending } = useAccessMode();

  useEffect(() => () => reset(), [reset]);

  // Dashboard hands off the chosen subscription via `?subscriptionId=` so the
  // user isn't asked to re-pick it (closes the lost-selection gap). Pre-select
  // once on mount; a foreign/invalid id is rejected server-side (v2 scopes the
  // subscription to its owner) and surfaces on the add-on step's error/retry
  // state, and the selection step still works when the param is absent.
  const preselectId = searchParams.get("subscriptionId");
  useEffect(() => {
    if (preselectId && selectedSubscriptionId === null) {
      selectSubscription(preselectId);
    }
  }, [preselectId, selectedSubscriptionId, selectSubscription]);

  // Add-on purchase is a new money-path flow — blocked under
  // PURCHASE_BLOCKED / RESTRICTED, and waiting while the policy is not known.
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
        <BackButton fallback="/dashboard" label={t("addons.back")} />
        <div className="flex items-center gap-2">
          <Plus className="h-5 w-5 text-(--brand-ink)" />
          <h1 className="text-lg font-semibold">{t("addons.title")}</h1>
        </div>
      </div>

      <StepTransition stepKey={step}>
        {step === "subscriptions" && <SelectSubscription />}
        {step === "addon" && <SelectAddOn />}
        {step === "gateway" && <SelectGateway />}
        {step === "review" && <ReviewStep />}
        {step === "checkout" && <CheckoutStep />}
      </StepTransition>
    </div>
  );
}

function SelectSubscription() {
  const { t } = useTranslation();
  const { selectedSubscriptionId, selectSubscription } = useAddOnStore();

  const { data, isLoading } = useQuery({
    queryKey: subscriptionQueryKeys.all,
    queryFn: getAllSubscriptions,
    staleTime: 60_000,
  });

  const active = (data?.subscriptions ?? []).filter(
    (s) => s.status === "ACTIVE" || s.status === "LIMITED",
  );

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
        <TipCard tone="info">{t("addons.noneActive")}</TipCard>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <p className="px-5 text-sm text-[color:var(--brand-muted-foreground)]">{t("addons.selectSubtitle")}</p>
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
    </div>
  );
}

function SelectAddOn() {
  const { t, i18n } = useTranslation();
  // `defaultCurrency` too: the card's price is the cabinet's currency, as on
  // every other price in the bundle (`./addon-price`).
  const { customIcons, defaultCurrency } = useBranding();
  const queryClient = useQueryClient();
  const { selectedSubscriptionId, selectAddOn, selectGateway, setStep } = useAddOnStore();
  // The free reset the user is being asked to confirm — `null` = no dialog.
  const [resetTarget, setResetTarget] = useState<EligibleAddOn | null>(null);
  // On a subscription of two parts, the part whose traffic that reset zeroes:
  // chosen in the dialog, and forgotten each time the dialog opens.
  const [resetPart, setResetPart] = useState<AddOnTargetPart | null>(null);

  // v2 authoritative eligibility: the backend computes what's offerable against
  // THIS subscription's active-term baseline (finite-limit gating + plan
  // applicability already applied server-side), so the wizard never builds its
  // catalog from a possibly-stale client plan snapshot and can't late-reject at
  // checkout. Keyed by subscriptionId and shared with the dashboard top-up gate.
  const { data: eligibility, isLoading, isError, refetch } = useQuery({
    queryKey: ["add-ons-eligibility", selectedSubscriptionId],
    queryFn: () => getSubscriptionAddOns(selectedSubscriptionId ?? ""),
    enabled: selectedSubscriptionId !== null,
    staleTime: 60_000,
  });
  const { data: gateways = [] } = useQuery({
    queryKey: ["gateways"],
    queryFn: getEnabledGateways,
    staleTime: 300_000,
  });

  // Server already withholds ineligible add-ons — no client-side limit filter.
  const visible = eligibility?.addOns ?? [];
  // Each end is read on the operator's clock, which comes with the same answer.
  const endContext = { displayTimeZone: eligibility?.displayTimeZone, language: i18n.language };

  const isTma = !!window.Telegram?.WebApp?.initData;

  /**
   * Takes a free reset. Deliberately NOT a checkout: no gateway, no
   * transaction, nothing to settle.
   *
   * The allowance is re-counted by the backend, so `ok: false` is an expected
   * answer — a second tab, or a reset taken on another device — and is shown as
   * a plain message. Either way the eligibility query is invalidated so the card
   * stops claiming a free use the user no longer has.
   *
   * On a subscription of two parts the reset names the part; on every other
   * one the call is exactly what it was. A refusal about the part — a list
   * read before the subscription had two, a part that can no longer be reset —
   * is said in its own words rather than as «Не удалось обнулить трафик».
   */
  const freeReset = useMutation({
    mutationFn: ({ addOn, targetPart }: { addOn: EligibleAddOn; targetPart: AddOnTargetPart | undefined }) =>
      targetPart === undefined
        ? claimFreeTrafficReset(selectedSubscriptionId ?? "", addOn.id)
        : claimFreeTrafficReset(selectedSubscriptionId ?? "", addOn.id, targetPart),
    onSettled: () => {
      void queryClient.invalidateQueries({
        queryKey: ["add-ons-eligibility", selectedSubscriptionId],
      });
      // Consumed traffic changed — the dashboard's gauge is now stale.
      void queryClient.invalidateQueries({ queryKey: subscriptionQueryKeys.root });
      setResetTarget(null);
    },
    onSuccess: (result) => {
      if (result.ok) toast.success(t("addons.resetTrafficDone"));
      else toast.error(t(readFreeResetPartRefusal(result) ?? "addons.resetTrafficFailed"));
    },
    onError: (error) => toast.error(t(readFreeResetPartRefusal(error) ?? "addons.resetTrafficFailed")),
  });

  const onPick = (addOn: EligibleAddOn) => {
    // A free reset never enters the wizard: there is no gateway to pick and no
    // checkout to review, so the confirmation IS the whole flow. A paid one
    // falls through and is bought like any other add-on.
    if (resolveAddOnPickPath(addOn) === "FREE_RESET") {
      setResetPart(null);
      setResetTarget(addOn);
      return;
    }
    // Free add-on: skip gateway selection only when an OFFERABLE gateway
    // carries the zero-priced row (channel-compatible + matching currency).
    // Otherwise fall through to the (filtered) gateway step rather than
    // silently picking a currency-mismatched gateway.
    if (isFree(addOn)) {
      const freeGw = gateways.find(
        (gw) =>
          isGatewayOfferable(gw, addOn, isTma) &&
          addOn.prices.some((p) => p.currency === gw.currency && Number(p.price) === 0),
      );
      if (freeGw) {
        selectAddOn(addOn);
        selectGateway({
          id: freeGw.type,
          label: gatewayLabel(freeGw.type, freeGw.displayName),
          icon: "💳",
          currency: freeGw.currency,
        });
        return;
      }
    }
    selectAddOn(addOn);
  };

  if (isLoading) {
    return (
      <div className="px-5 space-y-2">
        {[1, 2].map((i) => (
          <div key={i} className="theme-skeleton h-16 animate-pulse rounded-2xl" />
        ))}
      </div>
    );
  }

  if (isError) {
    return (
      <div className="px-5 space-y-3">
        <TipCard tone="danger">{t("addons.loadError")}</TipCard>
        <StadiumButton fullWidth onClick={() => void refetch()}>
          {t("addons.retry")}
        </StadiumButton>
        <StadiumButton fullWidth variant="ghost" onClick={() => setStep("subscriptions")}>
          {t("addons.back")}
        </StadiumButton>
      </div>
    );
  }

  if (visible.length === 0) {
    return (
      <div className="px-5 space-y-3">
        <TipCard tone="info">{t("addons.empty")}</TipCard>
        <StadiumButton fullWidth variant="ghost" onClick={() => setStep("subscriptions")}>
          {t("addons.back")}
        </StadiumButton>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <p className="px-5 text-sm text-muted-foreground">{t("addons.description")}</p>
      <div className="px-5 space-y-2">
        {visible.map((addOn) => {
          const price = pickAddOnPrice(addOn.prices, defaultCurrency);
          const free = isFree(addOn);
          const customId = customIconId(addOn.icon);
          const custom = customId ? customIcons.find((c) => c.id === customId) : undefined;
          const BuiltIn = resolveBuiltInIcon(addOn.icon);
          const endLabel = describeAddOnEnd(addOn, t, endContext);
          // An add-on that can go to one part only says which, right on the
          // card («+50 ГБ трафика → Обход»). With two there is nothing to say
          // yet: the customer chooses on the confirmation.
          const partDecision = decideTargetPart(addOn, null);
          const goesTo =
            partDecision.kind === "implicit"
              ? t("addons.targetPart.to", { part: targetPartLabel(eligibility?.parts, partDecision.part, t) })
              : null;
          const TypeFallback =
            addOn.type === "EXTRA_TRAFFIC"
              ? Gauge
              : addOn.type === "RESET_TRAFFIC"
                ? RotateCcw
                : Smartphone;
          return (
            <button
              key={addOn.id}
              onClick={() => onPick(addOn)}
              className="theme-surface theme-outline flex w-full items-center gap-3 rounded-[var(--radius-card)] p-4 text-left transition-[filter,transform] hover:brightness-105 active:scale-[0.98]"
            >
              <div className="theme-surface-high flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-item)] text-(--brand-ink)">
                {isEmojiIcon(addOn.icon) ? (
                  <EmojiText text={addOn.icon} className="text-xl leading-none" />
                ) : custom ? (
                  <CustomIconView url={custom.url} color={custom.color} className="h-5 w-5" />
                ) : BuiltIn ? (
                  <BuiltIn className="h-5 w-5" />
                ) : (
                  <TypeFallback className="h-5 w-5" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-[color:var(--brand-foreground)]">{addOn.name}</p>
                <p className="text-xs text-[color:var(--brand-muted-foreground)]">
                  {addOn.type === "EXTRA_TRAFFIC"
                    ? t("addons.extraTraffic", { value: addOn.value })
                    : addOn.type === "RESET_TRAFFIC"
                      ? isFreeResetTraffic(addOn)
                        ? t("addons.resetTrafficFree", {
                            count: addOn.freeAllowance?.freeRemaining ?? 0,
                          })
                        : t("addons.resetTraffic")
                      : t("addons.extraDevices", { count: addOn.value })}
                  {goesTo !== null && <span data-testid="addon-target-part"> {goesTo}</span>}
                </p>
                {addOn.type === "RESET_TRAFFIC" && (
                  /* Said on the CARD, not only in a confirmation the customer
                     may dismiss without reading: a reset that took their bought
                     gigabytes would be the obvious fear, and it does not. */
                  <p className="mt-0.5 text-[11px] text-[color:var(--brand-muted-foreground)]">
                    {t("addons.resetTrafficNote")}
                  </p>
                )}
                {addOn.description && (
                  <p className="mt-0.5 line-clamp-2 text-xs text-[color:var(--brand-muted-foreground)]">{addOn.description}</p>
                )}
                {endLabel !== null && (
                  <p className="mt-0.5 text-[11px] text-[color:var(--brand-muted-foreground)]">{endLabel}</p>
                )}
              </div>
              {/* A reset covered by the allowance says so instead of showing a
                  price. Gating this on "all prices are zero" put 99 ₽ next to
                  the words "бесплатно ещё 1 раз" on the very configuration the
                  setting exists for. */}
              {isFreeResetTraffic(addOn) ? (
                <span className="shrink-0 text-sm font-semibold text-(--brand-ink-text)">
                  {t("addons.free")}
                </span>
              ) : (
                price && (
                  <span className="shrink-0 text-sm font-semibold text-(--brand-ink-text)">
                    {free ? t("addons.free") : formatPrice(price.price, price.currency)}
                  </span>
                )
              )}
            </button>
          );
        })}
      </div>
      <div className="px-5 pt-2">
        <StadiumButton fullWidth variant="ghost" onClick={() => setStep("subscriptions")}>
          {t("addons.back")}
        </StadiumButton>
      </div>
      <ResetTrafficConfirmDialog
        addOn={resetTarget}
        parts={eligibility?.parts}
        chosenPart={resetPart}
        onChoosePart={setResetPart}
        onOpenChange={(open) => {
          if (!open && !freeReset.isPending) setResetTarget(null);
        }}
        onConfirm={() => {
          if (!resetTarget) return;
          // Never without the part where there are two: the button is disabled
          // until it is chosen, and this is the same rule for any other way in.
          const decision = decideTargetPart(resetTarget, resetPart);
          if (!isTargetPartSettled(decision)) return;
          freeReset.mutate({ addOn: resetTarget, targetPart: targetPartToSend(decision) });
        }}
        isPending={freeReset.isPending}
      />
    </div>
  );
}

/**
 * The confirmation shown before a free traffic reset is taken.
 *
 * It exists because the action cannot be undone and cannot be refunded: it
 * spends one of a finite number of free resets, and there is no path back. So
 * it states plainly what changes (consumed traffic → zero), what does NOT
 * change (the plan's limit, and any extra gigabytes already bought, which keep
 * running to their own expiry), and how many free resets are left afterwards.
 *
 * On a subscription of two parts it also settles WHICH part is reset, since
 * this dialog is the whole flow: with two parts that have a limit the customer
 * chooses here and cannot confirm before they have; with one the dialog says
 * which it is.
 */
function ResetTrafficConfirmDialog(props: {
  readonly addOn: EligibleAddOn | null;
  /** The offer's names for the parts; read softly, `undefined` when it has none. */
  readonly parts: unknown;
  readonly chosenPart: AddOnTargetPart | null;
  readonly onChoosePart: (part: AddOnTargetPart) => void;
  readonly onOpenChange: (open: boolean) => void;
  readonly onConfirm: () => void;
  readonly isPending: boolean;
}): React.JSX.Element {
  const { t } = useTranslation();
  const leftAfter = props.addOn ? freeResetsLeftAfter(props.addOn) : 0;
  const partDecision = props.addOn ? decideTargetPart(props.addOn, props.chosenPart) : null;

  return (
    <Dialog open={props.addOn !== null} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-w-xs">
        <DialogHeader>
          <DialogTitle>{props.addOn?.name ?? t("addons.resetTrafficTitle")}</DialogTitle>
          <DialogDescription>{t("addons.resetTrafficConfirm")}</DialogDescription>
        </DialogHeader>
        <p className="text-xs text-[color:var(--brand-muted-foreground)]">
          {t("addons.resetTrafficKeeps")}
        </p>
        <p className="text-xs text-[color:var(--brand-muted-foreground)]">
          {t("addons.resetTrafficRemaining", { count: leftAfter })}
        </p>
        {partDecision?.kind === "implicit" && (
          <ReviewRow
            label={t("addons.targetPart.label")}
            value={t("addons.targetPart.to", { part: targetPartLabel(props.parts, partDecision.part, t) })}
          />
        )}
        {partDecision?.kind === "choice" && (
          <TargetPartChoice
            question={t("addons.targetPart.chooseReset")}
            parts={partDecision.parts}
            chosen={partDecision.chosen}
            labelOf={(part) => targetPartLabel(props.parts, part, t)}
            onChoose={props.onChoosePart}
            disabled={props.isPending}
          />
        )}
        <div className="mt-2 flex flex-col gap-2">
          <StadiumButton
            size="lg"
            fullWidth
            loading={props.isPending}
            disabled={partDecision !== null && !isTargetPartSettled(partDecision)}
            icon={<RotateCcw className="h-5 w-5" />}
            onClick={props.onConfirm}
          >
            {t("addons.resetTrafficAction")}
          </StadiumButton>
          <StadiumButton
            variant="ghost"
            size="md"
            fullWidth
            disabled={props.isPending}
            onClick={() => props.onOpenChange(false)}
          >
            {t("common.cancel")}
          </StadiumButton>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The choice between the two parts of a subscription issued from a plan of two
 * parts — which one the traffic is added to, or reset for.
 *
 * Shown on the confirmation, where the customer is about to pay, and in the
 * free reset's dialog, which is its own confirmation. Two buttons side by side
 * under the question, each under the operator's own name for the part; neither
 * is chosen beforehand, because the page has no way to know which the customer
 * means and the money would go to the wrong one silently. A radio group for a
 * screen reader; a long name is cut rather than allowed to break the row.
 */
function TargetPartChoice(props: {
  readonly question: string;
  readonly parts: readonly AddOnTargetPart[];
  readonly chosen: AddOnTargetPart | null;
  readonly labelOf: (part: AddOnTargetPart) => string;
  readonly onChoose: (part: AddOnTargetPart) => void;
  readonly disabled?: boolean;
}): React.JSX.Element {
  const questionId = useId();
  return (
    <div className="space-y-2" data-testid="addon-target-part-choice">
      <p id={questionId} className="text-sm text-[color:var(--brand-muted-foreground)]">
        {props.question}
      </p>
      <div role="radiogroup" aria-labelledby={questionId} className="grid grid-cols-2 gap-2">
        {props.parts.map((part) => {
          const selected = props.chosen === part;
          return (
            <button
              key={part}
              type="button"
              role="radio"
              aria-checked={selected}
              data-part={part}
              disabled={props.disabled}
              onClick={() => props.onChoose(part)}
              className={cn(
                "min-w-0 truncate rounded-[var(--radius-item)] border px-3 py-2 text-center text-sm font-medium transition-colors disabled:opacity-60",
                selected
                  ? "border-(--brand-ink) bg-(--brand-ink)/10 text-[color:var(--brand-foreground)]"
                  : "border-[color:var(--color-border-soft)] bg-[var(--color-surface)] text-[color:var(--brand-muted-foreground)]",
              )}
            >
              {props.labelOf(part)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function SelectGateway() {
  const { t } = useTranslation();
  const { selectedAddOn, selectGateway, setStep } = useAddOnStore();

  const { data: gateways = [], isLoading } = useQuery({
    queryKey: ["gateways"],
    queryFn: getEnabledGateways,
    staleTime: 300_000,
  });
  // The partner info the upgrade screen reads, under the same key: the balance
  // is offered here on the same terms (`balancePriceFor`).
  const { data: partner, isLoading: partnerLoading } = useQuery({
    queryKey: ["partner", "info"],
    queryFn: getPartnerInfo,
    staleTime: 60_000,
  });
  const balancePrice = balancePriceFor(selectedAddOn ?? null, partner);
  const balanceHold = standingBalanceHold(partner?.balanceHold);

  const choose = (gw: { type: string; displayName?: string | null; displayIconSvg?: string | null; currency: string }) =>
    selectGateway({
      id: gw.type,
      label: gatewayLabel(gw.type, gw.displayName),
      icon: "💳",
      ...(gw.displayIconSvg ? { iconSvg: gw.displayIconSvg } : {}),
      currency: gw.currency,
    });

  const isTma = !!window.Telegram?.WebApp?.initData;
  // Only offer gateways that are channel-compatible AND carry a price in their
  // currency for the selected add-on — so the user can never pick a gateway
  // that the backend would reject with a late "no price" / channel error.
  const offerable = useMemo(
    () =>
      [...gateways]
        .filter((gw) => isGatewayOfferable(gw, selectedAddOn ?? null, isTma))
        .sort((a, b) => {
          if (isTma) {
            if (a.type === "TELEGRAM_STARS") return -1;
            if (b.type === "TELEGRAM_STARS") return 1;
          }
          return 0;
        }),
    [gateways, isTma, selectedAddOn],
  );

  const refusalFor = (gw: (typeof offerable)[number]) => {
    const row = selectedAddOn?.prices.find((p) => p.currency === gw.currency);
    return row ? gatewayRefusal(t,gw.amountLimits,row.price,gw.currency) : null;
  };

  // One gateway and no balance to offer beside it: nothing to choose.
  useEffect(() => {
    if (!isLoading && !partnerLoading && balancePrice === null && offerable.length === 1 && !refusalFor(offerable[0]!)) choose(offerable[0]!);
  }, [isLoading, partnerLoading, balancePrice, offerable]); // eslint-disable-line react-hooks/exhaustive-deps

  const priceFor = (currency: string): string | null => {
    const row = selectedAddOn?.prices.find((p) => p.currency === currency);
    return row ? formatPrice(row.price, row.currency) : null;
  };

  if (isLoading) {
    return (
      <div className="px-5 space-y-2">
        {[1, 2, 3].map((i) => (
          <div key={i} className="theme-skeleton h-16 animate-pulse rounded-2xl" />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <h2 className="px-5 text-base font-semibold">{t("addons.selectGateway")}</h2>
      {selectedAddOn && (
        <p className="px-5 text-sm text-[color:var(--brand-muted-foreground)]">{selectedAddOn.name}</p>
      )}
      <div className="px-5 space-y-2">
        {balancePrice !== null && partner && (
          <>
            {/* On hold after a password recovery it is still shown — without a
                press — and the notice under it says for how long and why. */}
            <button
              type="button"
              data-testid="addon-pay-with-balance"
              disabled={balanceHold !== null}
              aria-describedby={balanceHold ? ADDON_BALANCE_HOLD_NOTICE_ID : undefined}
              onClick={() =>
                selectGateway({
                  id: PARTNER_BALANCE_METHOD,
                  label: t("addons.payWithBalance"),
                  icon: "💳",
                  currency: balancePrice.currency,
                })
              }
              className="w-full glass-card p-4 flex items-center gap-4 hover:border-(--brand-ink)/30 active:scale-[0.98] transition-all disabled:opacity-60 disabled:active:scale-100"
            >
              <Wallet className="h-7 w-7 shrink-0 text-(--brand-ink)" aria-hidden />
              <div className="min-w-0 flex-1 text-left">
                <p className="font-medium text-[color:var(--brand-foreground)]">{t("addons.payWithBalance")}</p>
                <p className="text-xs text-[color:var(--brand-muted-foreground)]">
                  {t("addons.balanceAvailable", {
                    amount: (partner.balance / 100).toFixed(2),
                    currency: partner.balanceCurrency,
                  })}
                </p>
              </div>
              <span className="shrink-0 text-sm font-semibold text-(--brand-ink-text)">
                {formatPrice(balancePrice.price, balancePrice.currency)}
              </span>
            </button>
            {balanceHold && <PartnerBalanceHoldNotice hold={balanceHold} id={ADDON_BALANCE_HOLD_NOTICE_ID} />}
          </>
        )}
        {offerable.map((gw) => {
          const price = priceFor(gw.currency);
          const amountProblem = refusalFor(gw);
          return (
            <button
              key={gw.type}
              disabled={!!amountProblem}
              onClick={() => choose(gw)}
              className="w-full glass-card p-4 flex items-center gap-4 hover:border-(--brand-ink)/30 active:scale-[0.98] transition-all"
            >
              <GatewayIcon type={gw.type} currency={gw.currency} iconSvg={gw.displayIconSvg} className="h-7 w-7 shrink-0" />
              <div className="min-w-0 flex-1 text-left">
                <p className="font-medium text-[color:var(--brand-foreground)]">{gatewayLabel(gw.type, gw.displayName)}</p>
                <p className="whitespace-pre-line text-xs text-[color:var(--brand-muted-foreground)]">{gatewayCaption(gw)}</p>
                {amountProblem && <p className="text-xs text-[color:var(--brand-foreground)]">{amountProblem}</p>}
              </div>
              {price && (
                <span className="shrink-0 text-sm font-semibold text-(--brand-ink-text)">{price}</span>
              )}
            </button>
          );
        })}
        {offerable.length === 0 && balancePrice === null && (
          <div className="py-8 text-center text-sm text-[color:var(--brand-muted-foreground)]">
            {gateways.length === 0 ? t("purchase.gateway.empty") : t("addons.noCompatibleGateway")}
          </div>
        )}
      </div>
      <div className="px-5">
        <StadiumButton fullWidth variant="ghost" onClick={() => setStep("addon")}>
          {t("addons.back")}
        </StadiumButton>
      </div>
    </div>
  );
}

function ReviewStep() {
  const { t, i18n } = useTranslation();
  const {
    selectedSubscriptionId,
    selectedAddOn,
    selectedGateway,
    selectedTargetPart,
    selectTargetPart,
    confirm,
    setStep,
  } = useAddOnStore();

  const { data: subsData } = useQuery({
    queryKey: subscriptionQueryKeys.all,
    queryFn: getAllSubscriptions,
    staleTime: 60_000,
  });
  const sub = (subsData?.subscriptions ?? []).find((s) => s.id === selectedSubscriptionId) ?? null;
  // The offer the add-on was picked from, for the operator's «Часовой пояс»
  // its end is read in — normally still cached from the list a step ago.
  const { data: offer } = useQuery({
    queryKey: ["add-ons-eligibility", selectedSubscriptionId],
    queryFn: () => getSubscriptionAddOns(selectedSubscriptionId ?? ""),
    enabled: selectedSubscriptionId !== null,
    staleTime: 60_000,
  });

  useEffect(() => {
    if (!selectedAddOn || !selectedGateway) setStep("addon");
  }, [selectedAddOn, selectedGateway, setStep]);
  if (!selectedAddOn || !selectedGateway) return null;

  const free = isFree(selectedAddOn);
  const priceRow = selectedAddOn.prices.find((p) => p.currency === selectedGateway.currency);
  const priceLabel = free
    ? t("addons.free")
    : priceRow
      ? formatPrice(priceRow.price, priceRow.currency)
      : "—";
  // EVERY type, named. A two-way ternary put a traffic reset in the devices
  // branch, so the last screen before "Перейти к оплате" read "+1 устройство"
  // above the total — the customer paying on a screen describing a different
  // product. `value` is forced to at least 1 by the panel, so there was no
  // nonsense number to notice it by.
  const valueLabel =
    selectedAddOn.type === "EXTRA_TRAFFIC"
      ? t("addons.extraTraffic", { value: selectedAddOn.value })
      : selectedAddOn.type === "RESET_TRAFFIC"
        ? t("addons.resetTraffic")
        : t("addons.extraDevices", { count: selectedAddOn.value });
  // Said again on the last screen before the payment: what the money buys
  // includes when it stops — and, when a traffic reset less than a day away
  // ends it, a warning above the button. Both wait for the offer's zone rather
  // than print a time in a zone it is not.
  const endContext =
    offer === undefined ? null : { displayTimeZone: offer.displayTimeZone, language: i18n.language };
  const endLabel = endContext === null ? null : describeAddOnEnd(selectedAddOn, t, endContext);
  const resetSoonLabel = endContext === null ? null : describeResetSoon(selectedAddOn, t, endContext);
  // A subscription of two parts: which part the traffic goes to, settled here,
  // on the last screen before the money. With two parts that have a limit the
  // customer chooses, and «Перейти к оплате» waits for it; with one the screen
  // says which («→ Обход»); on every other subscription there is nothing to say.
  // The names come with the same offer; until it arrives the page uses its own.
  const partDecision = decideTargetPart(selectedAddOn, selectedTargetPart);
  const partSettled = isTargetPartSettled(partDecision);

  return (
    <div className="space-y-4">
      <h2 className="px-5 text-base font-semibold">{t("addons.reviewTitle")}</h2>
      <div className="px-5">
        <div className="glass-card space-y-3 p-4">
          <ReviewRow label={t("addons.selectSubscription")} value={sub?.plan?.name ?? sub?.id ?? "—"} />
          <ReviewRow label={selectedAddOn.name} value={valueLabel} />
          {selectedAddOn.description && (
            <p className="text-xs text-[color:var(--brand-muted-foreground)]">{selectedAddOn.description}</p>
          )}
          {endLabel !== null && (
            <p className="text-xs text-[color:var(--brand-muted-foreground)]">{endLabel}</p>
          )}
          {partDecision.kind === "implicit" && (
            <ReviewRow
              label={t("addons.targetPart.label")}
              value={t("addons.targetPart.to", { part: targetPartLabel(offer?.parts, partDecision.part, t) })}
            />
          )}
          {partDecision.kind === "choice" && (
            <TargetPartChoice
              question={t(
                selectedAddOn.type === "RESET_TRAFFIC"
                  ? "addons.targetPart.chooseReset"
                  : "addons.targetPart.chooseTraffic",
              )}
              parts={partDecision.parts}
              chosen={partDecision.chosen}
              labelOf={(part) => targetPartLabel(offer?.parts, part, t)}
              onChoose={selectTargetPart}
            />
          )}
          <ReviewRow label={t("addons.selectGateway")} value={selectedGateway.label} />
          <div className="h-px bg-[color:var(--color-border-soft)]" />
          <div className="flex items-center justify-between">
            <span className="text-sm text-[color:var(--brand-muted-foreground)]">{t("addons.total")}</span>
            <span className="text-base font-semibold text-(--brand-ink-text)">{priceLabel}</span>
          </div>
        </div>
      </div>
      {resetSoonLabel !== null && (
        <div className="px-5">
          <TipCard tone="warning" data-testid="addon-reset-soon-warning">
            {resetSoonLabel}
          </TipCard>
        </div>
      )}
      <div className="px-5 space-y-2">
        {!partSettled && (
          <p className="text-center text-xs text-[color:var(--brand-muted-foreground)]" data-testid="addon-target-part-hint">
            {t("addons.targetPart.chooseHint")}
          </p>
        )}
        <StadiumButton fullWidth disabled={!partSettled} onClick={() => confirm()}>
          {free
            ? t("addons.confirmFree")
            : selectedGateway.id === PARTNER_BALANCE_METHOD
              ? t("addons.confirmBalance")
              : t("addons.confirm")}
        </StadiumButton>
        <StadiumButton fullWidth variant="ghost" onClick={() => setStep("addon")}>
          {t("addons.back")}
        </StadiumButton>
      </div>
    </div>
  );
}

function ReviewRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="truncate text-sm text-[color:var(--brand-muted-foreground)]">{label}</span>
      <span className="truncate text-right text-sm text-[color:var(--brand-foreground)]">{value}</span>
    </div>
  );
}

function CheckoutStep() {
  const { selectedGateway } = useAddOnStore();
  return selectedGateway?.id === PARTNER_BALANCE_METHOD ? <BalanceCheckoutStep /> : <GatewayCheckoutStep />;
}

/**
 * The partner balance pays: one request, debited and delivered by the panel at
 * once, no payment page. The key is per attempt (per mount), as on the gateway
 * checkout: a repeat of the same press is answered with the same payment.
 */
function BalanceCheckoutStep() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { selectedSubscriptionId, selectedAddOn, selectedTargetPart, setStep } = useAddOnStore();
  const partDecision = selectedAddOn ? decideTargetPart(selectedAddOn, selectedTargetPart) : null;
  const targetPart = partDecision === null ? undefined : targetPartToSend(partDecision);
  const idempotencyKey = useMemo(() => crypto.randomUUID(), []);
  const { data: partner } = useQuery({
    queryKey: ["partner", "info"],
    queryFn: getPartnerInfo,
    staleTime: 60_000,
  });

  const mutation = useMutation({
    mutationFn: () =>
      payAddOnWithPartnerBalance({
        addOnId: selectedAddOn!.id,
        subscriptionId: selectedSubscriptionId!,
        expectedAddOnRevision: selectedAddOn!.revision,
        idempotencyKey,
        ...(targetPart !== undefined ? { targetPart } : {}),
      }),
    onSuccess: () => {
      toast.success(t("addons.balancePaid"));
      void queryClient.invalidateQueries({ queryKey: ["add-ons-eligibility"] });
      void queryClient.invalidateQueries({ queryKey: subscriptionQueryKeys.all });
      void queryClient.invalidateQueries({ queryKey: ["devices"] });
      void queryClient.invalidateQueries({ queryKey: ["partner", "info"] });
      navigate("/dashboard", { replace: true });
    },
    onError: (error) => {
      // Signed out elsewhere, or the panel could not say: nothing was paid.
      const sessionRefusal = readSessionCheckRefusal(error);
      if (sessionRefusal !== null) {
        if (sessionRefusal === "unavailable") toast.error(t("auth.sessionCheckUnavailable"));
        setStep("review");
        return;
      }
      // The balance went on hold after the page read the partner info.
      const holdMessage = balanceHoldRefusalMessage(error, t, partner?.balanceHold?.timezone ?? null, i18n.language);
      if (holdMessage !== null) {
        toast.error(holdMessage);
        void queryClient.invalidateQueries({ queryKey: ["partner", "info"] });
        setStep("gateway");
        return;
      }
      const answer = answerBalanceAddOnFailure(error, selectedAddOn);
      toast.error(t(answer.messageKey));
      for (const stale of answer.reread) {
        void queryClient.invalidateQueries({ queryKey: REREAD_QUERY_KEYS[stale] });
      }
      setStep(answer.step);
    },
  });

  useEffect(() => {
    if (!selectedAddOn || !selectedSubscriptionId) {
      navigate("/dashboard", { replace: true });
      return;
    }
    if (partDecision !== null && !isTargetPartSettled(partDecision)) {
      setStep("review");
      return;
    }
    if (!mutation.isPending && !mutation.isSuccess && !mutation.isError) {
      mutation.mutate();
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="flex h-48 flex-col items-center justify-center gap-4" role="status" aria-live="polite">
      <div className="h-10 w-10 animate-spin rounded-full border-2 border-(--brand-ink) border-t-transparent" />
      <p className="text-sm text-[color:var(--brand-muted-foreground)]">{t("addons.creating")}</p>
    </div>
  );
}

function GatewayCheckoutStep() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { selectedSubscriptionId, selectedAddOn, selectedGateway, selectedTargetPart, setStep } = useAddOnStore();
  // The part of a subscription of two parts this purchase is for: the one the
  // customer chose on the confirmation, or the only one the add-on has. `null`
  // decision = no add-on held (the effect below leaves the page).
  const partDecision = selectedAddOn ? decideTargetPart(selectedAddOn, selectedTargetPart) : null;
  const targetPart = partDecision === null ? undefined : targetPartToSend(partDecision);
  // Stable per checkout attempt (per mount): a double-invoke / network-ambiguous
  // retry reuses the same key so the backend replays the draft instead of
  // minting a second PENDING transaction. A fresh attempt (remount) gets a new
  // key, so legitimately re-buying the same add-on later still works.
  const idempotencyKey = useMemo(() => crypto.randomUUID(), []);

  const mutation = useMutation({
    mutationFn: () =>
      purchaseAddOn({
        addOnId: selectedAddOn!.id,
        subscriptionId: selectedSubscriptionId!,
        gatewayType: selectedGateway!.id,
        // Pin the revision the user saw: an operator recompose during the wizard
        // is rejected upstream (ADDON_REVISION_CONFLICT) instead of buying stale.
        expectedAddOnRevision: selectedAddOn!.revision,
        idempotencyKey,
        // Only on a subscription of two parts. Without a part the request is,
        // key for key, the one this page has always sent.
        ...(targetPart !== undefined ? { targetPart } : {}),
      }),
    onSuccess: (result) => {
      // The subscription's eligibility changes after a top-up (a consumed /
      // now-ineligible add-on); drop the cached catalog so the dashboard gate
      // and wizard re-fetch instead of showing a stale offer for up to 60s.
      void queryClient.invalidateQueries({ queryKey: ["add-ons-eligibility"] });
      if (result.checkoutUrl) {
        // Stash the URL first: `startCheckoutRedirect` cannot navigate inside a
        // Telegram Mini App (no gesture on this path), so the buyer finishes
        // from the button on the return page — and that button needs this URL.
        savePendingCheckout(result.paymentId, result.checkoutUrl, {
          returnTo: "/addons",
          label: selectedAddOn?.name,
        });
        startCheckoutRedirect(result.checkoutUrl);
        navigate(`/payment-return?paymentId=${result.paymentId}`, { replace: true });
      } else {
        // Free add-on: applied instantly server-side, no redirect.
        toast.success(t("addons.freeApplied"));
        void queryClient.invalidateQueries({ queryKey: subscriptionQueryKeys.all });
        void queryClient.invalidateQueries({ queryKey: ["devices"] });
        navigate("/dashboard", { replace: true });
      }
    },
    onError: (error) => {
      // Keep the user inside the wizard so they can act without losing their
      // subscription / add-on / gateway selection — instead of bouncing to the
      // dashboard and starting over. A refusal the panel names says why and
      // goes back to the step where the next move is made, with what went
      // stale read again (`purchase-refusal.ts`); anything else keeps the
      // generic toast and the confirmation screen, for a retry.
      const answer = answerAddOnPurchaseFailure(error, selectedAddOn);
      toast.error(t(answer.messageKey));
      for (const stale of answer.reread) {
        void queryClient.invalidateQueries({ queryKey: REREAD_QUERY_KEYS[stale] });
      }
      setStep(answer.step);
    },
  });

  useEffect(() => {
    if (!selectedAddOn || !selectedSubscriptionId || !selectedGateway) {
      navigate("/dashboard", { replace: true });
      return;
    }
    // Two parts and none chosen: the confirmation does not let this step be
    // reached, but if it is — a restored store, a later change to that screen
    // — the purchase is not sent to be refused, or worse inferred. Back to the
    // confirmation, where the choice is made.
    if (partDecision !== null && !isTargetPartSettled(partDecision)) {
      setStep("review");
      return;
    }
    if (!mutation.isPending && !mutation.isSuccess && !mutation.isError) {
      mutation.mutate();
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="flex h-48 flex-col items-center justify-center gap-4" role="status" aria-live="polite">
      <div className="h-10 w-10 animate-spin rounded-full border-2 border-(--brand-ink) border-t-transparent" />
      <p className="text-sm text-[color:var(--brand-muted-foreground)]">{t("addons.creating")}</p>
    </div>
  );
}
