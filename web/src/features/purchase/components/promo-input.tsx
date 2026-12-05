/**
 * PromoInput
 * ──────────
 * Inline promo code input shown on the confirmation step of a purchase, a
 * renewal and a plan change. When a valid code is entered, the caller refreshes
 * the quote so the discount is in the price.
 *
 * ── Why it drives the panel's steps itself ─────────────────────────────────
 *
 * Activation is not one answer. A code that grants a plan or extra days has to
 * know WHICH subscription it lands on, and a buyer with none has to agree to a
 * new one being created — the panel answers `SELECT_SUBSCRIPTION` or
 * `CREATE_NEW` and waits. This field used to treat either as a plain error, so
 * a code the dedicated /promo screen activates in two taps simply did not work
 * on the screen where the buyer was already paying. The two steps are the same
 * two the /promo screen offers, worded with the same keys.
 */

import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Check, Tag, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { motion, AnimatePresence } from "motion/react";

import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { getAllSubscriptions } from "@/lib/api-client";
import type { PromoActivationResult } from "@/lib/api-client/promocodes";
import { subscriptionQueryKeys } from "@/lib/subscription-query-keys";

interface PromoInputProps {
  /** Called when a promo code is successfully activated (or cleared). */
  onPromoApplied: (code: string | null) => void;
  /**
   * Runs the activation. The panel's own answer is returned so this field can
   * take its steps; `activatePromocode` from `@/lib/api-client` is what every
   * caller passes.
   */
  activate: (
    code: string,
    opts?: { readonly subscriptionId?: string; readonly confirmCreateNew?: boolean },
  ) => Promise<PromoActivationResult>;
}

export function PromoInput({ onPromoApplied, activate }: PromoInputProps) {
  const { t } = useTranslation();
  const [code, setCode] = useState("");
  const [appliedCode, setAppliedCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The panel's pending steps: which subscriptions the reward may land on, and
  // whether the buyer agreed to a new one being created instead.
  const [selectIds, setSelectIds] = useState<readonly string[] | null>(null);
  const [confirmCreateNew, setConfirmCreateNew] = useState(false);

  // Labels for the subscription step. Same query key as everywhere else, so it
  // is the list the rest of the cabinet already holds rather than a new read.
  const { data: subscriptions } = useQuery({
    queryKey: subscriptionQueryKeys.all,
    queryFn: getAllSubscriptions,
    enabled: selectIds !== null,
    staleTime: 60_000,
  });

  const mutation = useMutation({
    mutationFn: (opts: { subscriptionId?: string; confirmCreateNew?: boolean }) =>
      activate(code.trim().toUpperCase(), opts),
    onSuccess: (result) => {
      switch (result.step) {
        case "ACTIVATED": {
          const applied = code.trim().toUpperCase();
          setSelectIds(null);
          setConfirmCreateNew(false);
          setAppliedCode(applied);
          setError(null);
          onPromoApplied(applied);
          return;
        }
        case "SELECT_SUBSCRIPTION":
          setConfirmCreateNew(false);
          setSelectIds(result.availableSubscriptionIds);
          return;
        case "CREATE_NEW":
          setSelectIds(null);
          setConfirmCreateNew(true);
          return;
        default:
          // Anything else — REJECTED, or a step from a newer panel — is a code
          // this buyer cannot use, and is said as such rather than as a green
          // check on a discount that was never granted.
          setError(t("promo.error"));
          onPromoApplied(null);
      }
    },
    onError: () => {
      setError(t("promo.error"));
      onPromoApplied(null);
    },
  });

  function handleApply() {
    const normalized = code.trim().toUpperCase();
    if (normalized.length < 3) return;
    setError(null);
    setSelectIds(null);
    setConfirmCreateNew(false);
    mutation.mutate({});
  }

  function handleClear() {
    setCode("");
    setAppliedCode(null);
    setError(null);
    setSelectIds(null);
    setConfirmCreateNew(false);
    onPromoApplied(null);
  }

  if (appliedCode) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-3 py-2">
        <Check className="h-4 w-4 text-emerald-400" />
        <span className="flex-1 text-sm font-mono text-emerald-300">{appliedCode}</span>
        <button onClick={handleClear} className="text-muted-foreground transition-colors hover:text-foreground">
          <X className="h-4 w-4" />
        </button>
      </div>
    );
  }

  // Step: the reward has to land on one of the buyer's own subscriptions.
  if (selectIds !== null) {
    const list = subscriptions?.subscriptions ?? [];
    return (
      <div className="space-y-2">
        <p className="text-sm font-medium">{t("promo.selectSubscription.title")}</p>
        <p className="text-xs text-muted-foreground">{t("promo.selectSubscription.description")}</p>
        {selectIds.map((id) => {
          const subscription = list.find((candidate) => candidate.id === id);
          const label =
            subscription?.plan?.name ??
            subscription?.profileName ??
            `${t("promo.subscriptionLabel")} ${id.slice(-6)}`;
          return (
            <button
              key={id}
              type="button"
              disabled={mutation.isPending}
              onClick={() => mutation.mutate({ subscriptionId: id })}
              className="theme-surface-high flex w-full items-center justify-between rounded-xl border px-4 py-3 text-left text-sm transition-colors hover:border-(--brand-ink)/50 disabled:opacity-50"
            >
              <span>{label}</span>
              <Check className="h-4 w-4 opacity-40" />
            </button>
          );
        })}
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setSelectIds(null);
            setError(null);
          }}
        >
          {t("promo.createNew.cancel")}
        </Button>
      </div>
    );
  }

  // Step: there is no subscription to land on, so the code creates one — and
  // creating one is the buyer's decision, not a side effect of activating.
  if (confirmCreateNew) {
    return (
      <div className="space-y-2">
        <p className="text-sm font-medium">{t("promo.createNew.title")}</p>
        <p className="text-xs text-muted-foreground">{t("promo.createNew.description")}</p>
        <div className="flex gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => mutation.mutate({ confirmCreateNew: true })}
            disabled={mutation.isPending}
          >
            {t("promo.createNew.confirm")}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setConfirmCreateNew(false)} disabled={mutation.isPending}>
            {t("promo.createNew.cancel")}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Tag className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder={t("promo.placeholder")}
            className="pl-9 font-mono uppercase text-sm"
            maxLength={64}
            onKeyDown={(e) => e.key === "Enter" && handleApply()}
          />
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={handleApply}
          disabled={code.length < 3 || mutation.isPending}
          className="shrink-0"
        >
          {mutation.isPending ? "..." : t("promo.activate")}
        </Button>
      </div>
      <AnimatePresence>
        {error && (
          <motion.p
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            className="text-xs text-red-400"
          >
            {error}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}
