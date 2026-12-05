/**
 * TransactionsPage
 * ────────────────
 * Payment history — shows all user transactions with date, amount, gateway,
 * status badge, and the payment number support finds a payment by.
 *
 * ── Why it pages ───────────────────────────────────────────────────────────
 *
 * The ledger is unbounded and this screen used to ask for the first fifty rows
 * and stop: a subscriber with more payments had a history that simply ended, and
 * no way to find the one row they cared about. It asks for a page at a time now,
 * «показать ещё» appends the next one, and a state filter narrows the list the
 * panel queries rather than the rows already loaded.
 *
 * Two things a row can also DO:
 *   - a payment still waiting for the provider keeps its invoice link on the
 *     transaction row, so «Продолжить оплату» reopens the checkout long after
 *     the tab that started it is gone;
 *   - a completed payment the panel filed a «Мой налог» receipt for shows its
 *     number, which is the document a customer asks for.
 */

import { useState } from "react";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { ArrowRight, CreditCard, ReceiptText } from "lucide-react";
import { BackButton } from "@/components/ui/back-button";
import { motion } from "motion/react";

import { getTransactions, type TransactionStatusFilter } from "@/lib/api-client";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDateTime } from "@/lib/utils";
import { PaymentNumber } from "@/features/payment/payment-number";
import { savePendingCheckout } from "@/lib/pending-checkout";
import type { Transaction } from "@/types/api";

/** Rows per page. The panel caps a page at 100; this is what the screen asks. */
const PAGE_SIZE = 20;

/**
 * The states worth filtering by. FAILED, CANCELED and REFUNDED are what a
 * customer goes looking FOR (money came back, or a payment did not go through);
 * COMPLETED and the default list answer "what did I buy".
 */
const FILTERS: readonly (TransactionStatusFilter | null)[] = [
  null,
  "COMPLETED",
  "PENDING",
  "REFUNDED",
  "FAILED",
];

export default function TransactionsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<TransactionStatusFilter | null>(null);
  // How many pages are loaded. «Показать ещё» adds one; a filter starts over.
  const [loadedPages, setLoadedPages] = useState(1);

  const pageQueries = useQueries({
    queries: Array.from({ length: loadedPages }, (_, index) => ({
      queryKey: ["transactions", status, index + 1],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        getTransactions(index + 1, PAGE_SIZE, {
          signal,
          ...(status === null ? {} : { status }),
        }),
      staleTime: 30_000,
    })),
  });

  const first = pageQueries[0];
  const isLoading = first?.isLoading ?? false;
  const transactions: Transaction[] = pageQueries.flatMap(
    (query) => (query.data?.transactions ?? []) as Transaction[],
  );
  const total = first?.data?.total ?? transactions.length;
  const hasMore = transactions.length > 0 && transactions.length < total;

  /**
   * Reopens an unpaid payment's own invoice.
   *
   * The URL is stashed for the return page first, exactly as the flow that
   * created the checkout did: inside a Telegram Mini App the redirect cannot be
   * fired from here (no live gesture after a network round-trip), so the return
   * page's own button is what opens it.
   */
  function continuePayment(transaction: Transaction): void {
    if (!transaction.checkoutUrl) return;
    savePendingCheckout(transaction.paymentId, transaction.checkoutUrl, {
      returnTo: "/settings/transactions",
      label: transaction.title ?? undefined,
    });
    void queryClient.invalidateQueries({ queryKey: ["transactions"] });
    navigate(`/payment-return?paymentId=${encodeURIComponent(transaction.paymentId)}`);
  }

  return (
    <div className="min-h-full pb-6">
      {/* Header */}
      <div className="flex items-center gap-3 px-5 pt-6 pb-4">
        <BackButton fallback="/settings" label={t("common.back")} />
        <h1 className="text-lg font-semibold">{t("settings.transactions")}</h1>
      </div>

      {/* State filter. Narrowing the query, not the loaded rows: the panel
          pages over the filtered set. */}
      <div className="mb-3 flex flex-wrap gap-2 px-5">
        {FILTERS.map((value) => {
          const active = status === value;
          return (
            <button
              key={value ?? "all"}
              type="button"
              onClick={() => {
                setStatus(value);
                setLoadedPages(1);
              }}
              aria-pressed={active}
              className={`rounded-full px-3 py-1.5 text-xs font-medium transition-all active:scale-95 ${
                active
                  ? "bg-(--brand-primary) text-(--brand-primary-fg)"
                  : "theme-surface-high text-[color:var(--brand-foreground)] hover:brightness-105"
              }`}
            >
              {value === null ? t("activity.filterAll") : t(`activity.txStatus.${value}`)}
            </button>
          );
        })}
      </div>

      <div className="mx-5">
        {isLoading ? (
          <div className="space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-16 w-full rounded-2xl" />
            ))}
          </div>
        ) : transactions.length === 0 ? (
          <div className="theme-surface rounded-2xl border p-8 text-center">
            <CreditCard className="theme-subtle mx-auto h-8 w-8" />
            <p className="theme-muted mt-2 text-sm">{t("activity.noTransactions")}</p>
          </div>
        ) : (
          <div className="space-y-2">
            {transactions.map((tx, i) => (
              <motion.div
                key={tx.id ?? tx.paymentId ?? i}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.03 }}
                className="theme-surface flex items-center gap-3 rounded-2xl border p-3.5"
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/10">
                  <CreditCard className="h-4 w-4 text-amber-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <p className="theme-title truncate text-sm font-medium">
                      {tx.title ?? tx.plan?.name ?? tx.gatewayType ?? t("activity.paymentFallback")}
                    </p>
                    <StatusBadge status={tx.status} />
                  </div>
                  <div className="flex items-center justify-between mt-0.5">
                    <p className="theme-subtle text-xs">
                      {formatDateTime(tx.createdAt)}
                    </p>
                    <p className="theme-title text-xs font-medium">
                      {tx.pricing?.finalPrice ?? tx.amount ?? "—"} {tx.pricing?.currency ?? tx.currency ?? ""}
                    </p>
                  </div>
                  {tx.paymentId ? (
                    <PaymentNumber paymentId={tx.paymentId} className="theme-subtle mt-1.5" />
                  ) : null}
                  {/* An unpaid payment is still payable: the panel keeps the
                      provider's invoice link on the row precisely so it can be
                      finished from here. */}
                  {tx.status === "PENDING" && tx.checkoutUrl ? (
                    <button
                      type="button"
                      onClick={() => continuePayment(tx)}
                      className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-(--brand-ink-text)"
                    >
                      {t("activity.continuePayment")}
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  ) : null}
                  {/* The fiscal receipt, when one was filed and not voided. */}
                  {tx.receiptUuid ? (
                    <p className="theme-subtle mt-1.5 flex items-start gap-1 break-all text-[10px]">
                      <ReceiptText className="mt-0.5 h-3 w-3 shrink-0" />
                      <span>{t("activity.receiptNumber", { uuid: tx.receiptUuid })}</span>
                    </p>
                  ) : null}
                </div>
              </motion.div>
            ))}
            {hasMore && (
              <button
                type="button"
                onClick={() => setLoadedPages((pages) => pages + 1)}
                className="theme-surface w-full rounded-2xl border py-3 text-center text-sm font-medium"
              >
                {t("activity.showMore")}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const { t } = useTranslation();
  const colorMap: Record<string, string> = {
    COMPLETED: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20",
    PENDING: "bg-amber-500/10 text-amber-400 border-amber-500/20",
    FAILED: "bg-red-500/10 text-red-400 border-red-500/20",
    CANCELED: "bg-zinc-500/10 text-zinc-400 border-zinc-500/20",
    REFUNDED: "bg-zinc-500/10 text-zinc-400 border-zinc-500/20",
  };
  const cls = colorMap[status] ?? colorMap.PENDING;
  // Localized label from the shared txStatus map; unknown states fall back to
  // the raw enum so nothing renders blank.
  const label = t(`activity.txStatus.${status}`, status);
  return (
    <Badge variant="outline" className={`text-[10px] ${cls}`}>
      {label}
    </Badge>
  );
}
