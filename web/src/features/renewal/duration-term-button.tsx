/**
 * One term of a renewal, as a button that says what it costs.
 *
 * The renewal list carries only `{ id, days }` per term, so both term pickers on
 * the page used to print the day count and nothing else — while the purchase
 * step has always priced its terms. A subscriber choosing between a month and a
 * year could not see the difference without selecting each one and waiting for
 * the page to price it again.
 *
 * Both pickers now draw this, so the plan-less step and the subscriptions step
 * cannot drift. `hint === null` is a term the catalogue cannot price (a
 * withdrawn target, no price at all) and is the old button exactly.
 */
import { useTranslation } from "react-i18next";

import { PriceRate } from "@/components/ui/price-rate";
import type { DurationPriceHint } from "@/features/plans/duration-price-hint";
import type { PriceDisplaySettings } from "@/lib/price-display";
import { cn } from "@/lib/utils";

export interface DurationTermButtonProps {
  readonly days: number;
  readonly active: boolean;
  readonly hint: DurationPriceHint | null;
  readonly priceDisplay: PriceDisplaySettings;
  readonly onSelect: () => void;
}

export function DurationTermButton({ days, active, hint, priceDisplay, onSelect }: DurationTermButtonProps) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={active}
      className={cn(
        "rounded-full px-3 py-1.5 text-xs font-medium transition-all active:scale-95",
        active
          ? "bg-(--brand-primary) text-(--brand-primary-fg)"
          : "theme-surface-high text-[color:var(--brand-foreground)] hover:brightness-105",
      )}
    >
      <span className="block">{t("purchase.duration.days", { count: days })}</span>
      {hint !== null && (
        <span className="mt-0.5 flex flex-wrap items-center justify-center gap-1 text-[10px] font-normal opacity-90">
          <PriceRate
            amount={hint.amount}
            days={days}
            currency={hint.currency}
            display={priceDisplay}
            size="sm"
          />
          {hint.cashbackPoints > 0 && (
            <span className="rounded-full bg-amber-500/20 px-1 py-0.5 font-bold text-amber-300 ring-1 ring-amber-400/30">
              {t("purchase.duration.cashback", { count: hint.cashbackPoints })}
            </span>
          )}
        </span>
      )}
    </button>
  );
}
