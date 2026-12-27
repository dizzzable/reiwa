/**
 * MyAddOnsPage
 * ────────────
 * User-facing "My add-ons" history — durable add-on entitlements across the
 * user's subscriptions with their lifecycle state, value, price and dates.
 * Read-only; naturally empty until the entitlement ledger is populated.
 */
import { ReadFailure } from "@/components/ui/load-error-card";
import { isReadDenied } from "@/lib/read-failure";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Gauge, Smartphone, PackagePlus } from "lucide-react";
import { historyMotion } from "@/lib/history-page";
import { motion, useReducedMotion } from "motion/react";

import { BackButton } from "@/components/ui/back-button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { getAddOnEntitlements, getAllSubscriptions } from "@/lib/api-client";
import { subscriptionQueryKeys } from "@/lib/subscription-query-keys";
import type { UserAddOnEntitlement } from "@/types/api";
import {
  describeEntitlementEnd,
  describePurchaseMoment,
  type AddOnEndContext,
} from "@/features/addons/add-on-end";
import { entitlementPartLabel } from "@/features/addons/target-part";

const STATE_STYLES: Record<string, string> = {
  ACTIVE: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20",
  PENDING_ACTIVATION: "bg-amber-500/10 text-amber-400 border-amber-500/20",
  EXPIRING: "bg-amber-500/10 text-amber-400 border-amber-500/20",
  EXPIRED: "bg-zinc-500/10 text-zinc-400 border-zinc-500/20",
  REVERSED: "bg-red-500/10 text-red-400 border-red-500/20",
  REMEDIATION_REQUIRED: "bg-red-500/10 text-red-400 border-red-500/20",
};

const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: "$",
  RUB: "₽",
  USDT: "$",
  TON: "TON",
  XTR: "⭐",
};

function formatPrice(amount: string, currency: string): string {
  const n = Number(amount);
  const value = Number.isFinite(n) ? n.toFixed(2) : amount;
  const symbol = CURRENCY_SYMBOLS[currency];
  return symbol !== undefined ? `${symbol}${value}` : `${value} ${currency}`;
}

export default function MyAddOnsPage() {
  const { t, i18n } = useTranslation();

  const { data, isLoading, isFetching, isError, error, refetch } = useQuery({
    queryKey: ["add-on-entitlements"],
    queryFn: ({ signal }) => getAddOnEntitlements({ signal }),
    staleTime: 30_000,
  });
  const entitlements = isReadDenied(error) ? [] : data?.entitlements ?? [];
  // On a subscription of two parts traffic is bought for ONE of them, and the
  // row says which («+50 ГБ трафика → Обход»). The entitlement carries only
  // the part; its name is the operator's and comes with the subscriptions —
  // the list the dashboard already keeps. Words only: while it loads, when it
  // fails, or for a subscription it no longer holds, the row names no part.
  const { data: subscriptionsData } = useQuery({
    queryKey: subscriptionQueryKeys.all,
    queryFn: getAllSubscriptions,
    staleTime: 60_000,
  });
  // Ends are read on the operator's clock, which comes with the same answer.
  const endContext: AddOnEndContext = { displayTimeZone: data?.displayTimeZone, language: i18n.language };

  return (
    <div className="min-h-full pb-6">
      <div className="flex items-center gap-3 px-5 pb-4 pt-6">
        <BackButton fallback="/settings" label={t("common.back")} />
        <h1 className="text-lg font-semibold">{t("addonsHistory.title")}</h1>
      </div>

      <div className="mx-5">
        {isError && (
          <ReadFailure
            className="mb-3"
            hasData={entitlements.length > 0}
            pending={isFetching}
            onRetry={() => void refetch()}
          />
        )}
        {isLoading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-16 w-full rounded-2xl" />
            ))}
          </div>
        ) : isError && !entitlements.length ? null : entitlements.length === 0 ? (
          <div className="theme-surface rounded-2xl border p-8 text-center">
            <PackagePlus className="theme-subtle mx-auto h-8 w-8" />
            <p className="theme-muted mt-2 text-sm">{t("addonsHistory.empty")}</p>
          </div>
        ) : (
          <div className="space-y-2">
            {entitlements.map((ent, i) => (
              <EntitlementRow
                key={ent.id}
                entitlement={ent}
                index={i}
                endContext={endContext}
                partLabel={entitlementPartLabel(ent, subscriptionsData?.subscriptions)}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function EntitlementRow({
  entitlement,
  index,
  endContext,
  partLabel,
}: {
  entitlement: UserAddOnEntitlement;
  index: number;
  endContext: AddOnEndContext;
  /** The operator's name of the part this traffic went to, or `null` — nothing is said then. */
  partLabel: string | null;
}) {
  const { t } = useTranslation();
  const reduced = useReducedMotion();
  const Icon = entitlement.type === "EXTRA_TRAFFIC" ? Gauge : Smartphone;
  const valueLabel =
    entitlement.type === "EXTRA_TRAFFIC"
      ? t("addons.extraTraffic", { value: entitlement.valuePerUnit })
      : t("addons.extraDevices", { count: entitlement.valuePerUnit });
  const stateCls = STATE_STYLES[entitlement.state] ?? STATE_STYLES.PENDING_ACTIVATION;
  // All six current lifecycle states are mapped; a future backend state falls
  // back to the raw value rather than rendering a raw i18n key.
  const stateLabel = t(`addonsHistory.state.${entitlement.state}`, entitlement.state);
  // The offer's forms: «Действует до сброса трафика 01.10 в 03:20 (по Москве)
  // — через 7 дн.», «Действует до конца подписки 20.09» — or the old wording
  // from a panel that does not say which bound ends it.
  const endLabel = describeEntitlementEnd(entitlement, t, endContext);

  return (
    <motion.div
      {...historyMotion(index, reduced)}
      className="theme-surface flex items-center gap-3 rounded-2xl border p-3.5"
    >
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-(--brand-ink)/10 text-(--brand-ink)">
        <Icon className="h-4 w-4" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <p className="theme-title truncate text-sm font-medium">{entitlement.receiptName}</p>
          <Badge variant="outline" className={`shrink-0 text-[10px] ${stateCls}`}>
            {stateLabel}
          </Badge>
        </div>
        <p className="theme-muted mt-0.5 text-xs">
          {valueLabel}
          {partLabel !== null && (
            <span data-testid="entitlement-target-part"> {t("addons.targetPart.to", { part: partLabel })}</span>
          )}
        </p>
        <div className="mt-0.5 flex items-center justify-between">
          <p className="theme-subtle text-xs">{describePurchaseMoment(entitlement.purchasedAt, endContext)}</p>
          <p className="theme-title text-xs font-medium">
            {formatPrice(entitlement.totalAmount, entitlement.currency)}
          </p>
        </div>
        {endLabel !== null && <p className="theme-subtle mt-0.5 text-[11px]">{endLabel}</p>}
      </div>
    </motion.div>
  );
}
