/**
 * PriceRate
 * ─────────
 * One price, shown the way «Цены в кабинете» asks for it: the amount billed for
 * the period, or its effective monthly rate with the period total kept beside
 * it so the rate can be checked.
 *
 * It exists because the same three lines were being written out by hand on four
 * screens (the duration step of both wizards and both reviews), and each of them
 * got there separately. The decision itself is `priceRateParts`; this component
 * only formats it.
 */
import { useTranslation } from "react-i18next";

import {
  periodMonths,
  priceRateParts,
  type PriceDisplaySettings,
} from "@/lib/price-display";
import { cn } from "@/lib/utils";

/** The symbols the cabinet prints; a currency with none prints its code. */
const CURRENCY_SYMBOLS: Record<string, string> = {
  RUB: "₽",
  USD: "$",
  EUR: "€",
  USDT: "$",
  TON: "TON",
  XTR: "⭐",
};

export interface PriceRateProps {
  /** The period's own total, as the panel priced it. */
  readonly amount: number;
  /** The term those units are billed for. */
  readonly days: number;
  readonly currency: string;
  readonly display: PriceDisplaySettings;
  /** `sm` for a pill inside a button, `md` for a review row. */
  readonly size?: "sm" | "md";
  readonly className?: string;
}

export function PriceRate({ amount, days, currency, display, size = "md", className }: PriceRateProps) {
  const { t } = useTranslation();
  const parts = priceRateParts(amount, days, display);
  const symbol = CURRENCY_SYMBOLS[currency] ?? "";
  const headline = `${symbol}${parts.headline.toFixed(2)}`;
  return (
    <span className={cn("inline-flex flex-wrap items-baseline gap-1", className)} data-testid="price-rate">
      <span className={size === "sm" ? "text-xs font-semibold" : "font-semibold"}>
        {headline}
        {parts.perMonth && (
          <span className="ml-1 text-[11px] font-normal">{t("plans.perMonth")}</span>
        )}
      </span>
      {parts.periodTotal !== null && (
        <span className="text-[11px] opacity-[0.60]" data-testid="price-rate-period-total">
          {symbol}
          {parts.periodTotal.toFixed(2)} {t("plans.forPeriod", { count: periodMonths(days) })}
        </span>
      )}
    </span>
  );
}
