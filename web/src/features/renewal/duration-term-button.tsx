/**
 * The term picker of a renewal: one segmented control of terms, with the price
 * of the chosen term printed once beneath it.
 *
 * WHAT IT REPLACED, AND WHY
 * ────────────────────────
 * Both term pickers used to draw one pill per term, each pill full width, the day
 * count on top and `PriceRate` underneath. Three things were wrong with that:
 *
 *  1. With EMR on, the price printed TWICE in a row — «₽199.00 в месяц ₽199.00
 *     за 1 месяц» — inside a pill holding one 10 px line. Four terms meant four
 *     of those stacked, so the block read as four sentences instead of one
 *     choice. That is what the owner called ugly.
 *  2. `rounded-full` is not a token: it resolves to `3.40282e38px`. The operator
 *     sets the pill radius in «Эффекты и типографика» (`--radius-pill`), and this
 *     control ignored it. Owner asked about exactly that on 12.12.2026.
 *  3. Nothing moved when the chosen term changed, so the selection had no
 *     spatial continuity.
 *
 * WHAT IT IS NOW (owner picked variant C, 12.12.2026)
 * ──────────────────────────────────────────────────
 * One bar, the terms side by side, the chosen one marked by a thumb that SLIDES
 * between them. The price appears once, large, for the chosen term only — no
 * number is said twice, and the eye compares terms along one horizontal line.
 *
 * EVERY COLOUR AND RADIUS IS AN OPERATOR TOKEN
 * ────────────────────────────────────────────
 * `--brand-primary`, `--brand-primary-fg`, `--color-surface-high`,
 * `--color-border-soft`, `--brand-muted-foreground`, `--brand-ink-text`,
 * `--radius-pill`. Nothing is hard-coded, so a theme change repaints the control
 * with no code edit. `applyBrandingToDocument()` (src/lib/branding-document.ts)
 * writes all of them.
 *
 * The bar sits on `--color-surface-high`, the theme's "raised surface", so on the
 * `Liquid Glass` concept it reads as glass because the TOKEN behind it is
 * translucent — this component adds no blur of its own.
 *
 * ONE TERM MEANS NO BAR
 * ─────────────────────
 * A single term returns the price block alone: a segmented control with one
 * segment is a choice that is not a choice, and that was the other case the
 * owner called ugly.
 *
 * MOTION
 * ──────
 * The thumb is one `motion.span` with `layout`, so React re-renders the bar and
 * the thumb glides to the new segment — the mechanism `bottom-nav.tsx` already
 * uses for its active pill. Motion is skipped under `prefers-reduced-motion`:
 * there is NO app-wide `MotionConfig` in this cabinet (the docblock of
 * `step-transition.tsx` says there is; the source has none), so every animated
 * component asks for itself and so does this one.
 *
 * The discount badge reads the panel's own `discountPercent`/`discountSource`;
 * it never recomputes a percentage, so the cabinet cannot disagree with the
 * invoice.
 */
import { motion, useReducedMotion } from "motion/react";
import { useTranslation } from "react-i18next";

import type { DurationPriceHint } from "@/features/plans/duration-price-hint";
import { periodMonths, priceRateParts, type PriceDisplaySettings } from "@/lib/price-display";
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

/** One selectable term, as the renewal list carries it. */
export interface DurationTerm {
  /**
   * The panel's own row id. A number on some panels — `PlanDuration['id']` is
   * `string | number` — so it is only ever used as a React key here, never
   * compared to a day count.
   */
  readonly id: string | number;
  readonly days: number;
}

export interface DurationTermPickerProps {
  /** The terms this plan offers, in the order the panel published them. */
  readonly terms: readonly DurationTerm[];
  /** The chosen term's days, or `null` before anything was chosen. */
  readonly selectedDays: number | null;
  /**
   * The price hint for a term, or `null` when the catalogue cannot price it —
   * the bar still offers the term and the price line falls back to the day count.
   */
  readonly hintFor: (days: number) => DurationPriceHint | null;
  readonly priceDisplay: PriceDisplaySettings;
  readonly onSelect: (days: number) => void;
  readonly className?: string;
}

const symbolFor = (currency: string): string => CURRENCY_SYMBOLS[currency] ?? "";

/** «−12%», or nothing when the panel says this term carries no discount. */
function discountLabel(hint: DurationPriceHint | null): string | null {
  if (hint === null) return null;
  if (!Number.isFinite(hint.discountPercent) || hint.discountPercent <= 0) return null;
  if (hint.discountSource === "NONE") return null;
  return `−${Math.round(hint.discountPercent)}%`;
}

export function DurationTermPicker({
  terms,
  selectedDays,
  hintFor,
  priceDisplay,
  onSelect,
  className,
}: DurationTermPickerProps) {
  const { t } = useTranslation();
  const reduceMotion = useReducedMotion();

  if (terms.length === 0) return null;

  // Nothing chosen yet means the first term — the fallback both former call
  // sites used (`selectedDurations[subId] ?? durations[0].days`).
  const activeDays = selectedDays ?? terms[0]!.days;
  const activeHint = hintFor(activeDays);
  const multi = terms.length > 1;

  const parts = activeHint === null ? null : priceRateParts(activeHint.amount, activeDays, priceDisplay);
  const symbol = activeHint === null ? "" : symbolFor(activeHint.currency);
  const period = t("plans.forPeriod", { count: periodMonths(activeDays) });

  return (
    <div className={cn("min-w-0", className)}>
      {multi && (
        <div
          role="group"
          aria-label={t("renewal.durationLabel")}
          className="grid auto-cols-fr grid-flow-col gap-0.5 rounded-[var(--radius-pill)] border border-(--color-border-soft) bg-(--color-surface-high) p-[3px]"
        >
          {terms.map((term) => {
            const isActive = term.days === activeDays;
            const discount = discountLabel(hintFor(term.days));
            return (
              <button
                key={term.id}
                type="button"
                onClick={() => onSelect(term.days)}
                aria-pressed={isActive}
                className={cn(
                  "relative z-10 flex min-h-11 flex-col items-center justify-center rounded-[var(--radius-pill)] px-1 py-1.5 text-[11px] leading-tight font-semibold transition-colors duration-200",
                  isActive
                    ? "text-(--brand-primary-fg)"
                    : "text-(--brand-muted-foreground) hover:text-(--brand-foreground)",
                )}
              >
                {isActive && (
                  <motion.span
                    layout={!reduceMotion}
                    layoutId={reduceMotion ? undefined : "renewal-term-thumb"}
                    transition={{ type: "spring", stiffness: 420, damping: 34 }}
                    className="absolute inset-0 -z-10 rounded-[var(--radius-pill)] bg-(--brand-primary)"
                    aria-hidden
                  />
                )}
                <span className="relative">{t("purchase.duration.days", { count: term.days })}</span>
                {discount !== null && (
                  <span className="relative text-[8px] font-bold tabular-nums opacity-80">{discount}</span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* The chosen term's price, printed once. */}
      <div
        className={cn(
          "flex items-end justify-between gap-3",
          multi && "mt-2.5 border-t border-(--color-border-soft) pt-2.5",
        )}
      >
        <span className="text-2xl leading-none font-bold tracking-tight text-(--brand-ink-text) tabular-nums">
          {parts !== null && (
            <>
              {symbol}
              {parts.headline.toFixed(2)}
            </>
          )}
        </span>
        <span className="flex flex-col items-end gap-0.5 text-right">
          <span className="text-[10px] text-(--brand-muted-foreground)">
            {parts === null
              ? t("purchase.duration.days", { count: activeDays })
              : parts.perMonth
                ? // With EMR the headline is a rate; the period total stays beside
                  // it so the rate can be checked against what is billed — unless
                  // the operator removed the total on purpose.
                  parts.periodTotal !== null
                  ? `${t("plans.perMonth")} · ${symbol}${activeHint!.amount.toFixed(2)} ${period}`
                  : t("plans.perMonth")
                : period}
          </span>
          {activeHint !== null && activeHint.cashbackPoints > 0 && (
            <span className="rounded-[var(--radius-pill)] bg-(--brand-ink)/15 px-1.5 py-0.5 text-[9px] font-bold text-(--brand-ink-text)">
              {t("purchase.duration.cashback", { count: activeHint.cashbackPoints })}
            </span>
          )}
        </span>
      </div>
    </div>
  );
}
