import { usesStudioMark } from "@/components/reactbits/studio-theme";
/**
 * TariffCard
 * ──────────
 * The subscription-card-style tariff tile used on the `/plans` catalog AND in
 * the renewal "choose a tariff" step, so both read identically. Static (no
 * WebGL): per-plan gradient + texture + accent + clean icon + name + traffic +
 * description + "от {price}". Pass `selected` to render a selection ring (used
 * by the renewal picker).
 */
import { motion } from "motion/react";
import { createElement, useMemo, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { Check } from "lucide-react";

import type { Plan } from "@/types/api";
import { useBranding } from "@/lib/branding-provider";
import { useCardEffectSlot } from "@/lib/card-effect-budget";
import { brandAuroraStops, cn } from "@/lib/utils";
import { CardEffectLayer } from "@/components/reactbits/card-effect-layer";
import { CardWatermark } from "@/components/ui/card-watermark";
import { CustomIconView } from "@/components/ui/custom-icon-view";
import { EmojiText } from "@/components/ui/emoji-text";
import { customIconId, isEmojiIcon, resolvePlanIcon } from "./plan-icons";
import { resolvePlanCardStyle, readablePriceColor } from "./plan-card-visual";
import { describeSecondPartTraffic, trafficStrategyKey } from "./plan-traffic-facts";
import {
  DEFAULT_PRICE_DISPLAY,
  effectiveMonthlyRate,
  periodMonths,
  showsMonthlyRate,
} from "@/lib/price-display";

/** `:slug:` — a custom-emoji shortcode, as `components/ui/emoji-text` reads it. */
const CUSTOM_EMOJI = /:[a-z0-9_]+:/;

/**
 * Whether text carries a custom-emoji shortcode. Replacing tokens is
 * `EmojiText`'s job, but it reads the operator's packs through a query: a plan
 * with an ordinary name and description must not ask for them — the card is
 * rendered where no query provider exists, and nothing there needs the packs.
 */
function hasCustomEmoji(text: string): boolean {
  return CUSTOM_EMOJI.test(text);
}

const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: "$",
  RUB: "₽",
  USDT: "$",
  TON: "TON",
};

/**
 * Lowest price for a plan in the preferred display currency (gateway prices →
 * else operator `displayPrices`). Pure display selection, no conversion.
 */
function getLowestPlanPrice(
  plan: Plan,
  preferredCurrency: string,
  /**
   * Which number to minimise. `total` is the card's shipped «от»; `monthly` is
   * what «от X в месяц» must mean — the CHEAPEST rate, which is usually the
   * longest period, not the cheapest total.
   */
  by: "total" | "monthly" = "total",
): {
  amount: number;
  currency: string;
  days: number;
  originalAmount: number;
  discountPercent: number;
  discountSource: string;
} | null {
  const gateway = plan.durations.flatMap((d) =>
    d.prices.map((p) => ({
      currency: p.currency,
      amount: Number(p.price),
      originalAmount: p.originalPrice !== undefined ? Number(p.originalPrice) : Number(p.price),
      discountPercent: p.discountPercent ?? 0,
      discountSource: p.discountSource ?? "NONE",
      days: d.days,
    })),
  );
  const display = (plan.displayPrices ?? []).map((p) => ({
    currency: p.currency,
    amount: Number(p.price),
    // Operator display prices carry no per-user discount — show them as-is.
    originalAmount: Number(p.price),
    discountPercent: 0,
    discountSource: "NONE",
    days: p.days,
  }));
  const all = gateway.length ? gateway : display;
  if (!all.length) return null;
  const preferred = all.filter((p) => p.currency === preferredCurrency);
  const usd = all.filter((p) => p.currency === "USD");
  const rub = all.filter((p) => p.currency === "RUB");
  const list = preferred.length ? preferred : usd.length ? usd : rub.length ? rub : all;
  const minDays = Math.min(...all.map((p) => p.days));
  const score = (entry: (typeof list)[number]): number =>
    by === 'monthly' && showsMonthlyRate(entry.days)
      ? effectiveMonthlyRate(entry.amount, entry.days)
      : entry.amount;
  const min = list.reduce((m, p) => (score(p) < score(m) ? p : m), list[0]!);
  return {
    amount: min.amount,
    currency: min.currency,
    // With EMR the label describes the period whose RATE won, not the
    // shortest one — otherwise «от 249/мес (12 месяцев)» could name the wrong
    // period.
    days: by === 'monthly' ? min.days : minDays,
    originalAmount: min.originalAmount,
    discountPercent: min.discountPercent,
    discountSource: min.discountSource,
  };
}

/**
 * Best loyalty cashback on offer across a plan's durations, in points.
 *
 * The card summarises the WHOLE plan (it never picks a duration), so the only
 * honest single number here is the maximum — the badge says "up to". `0` means
 * "render nothing": no panel field, cashback switched off, or a buyer excluded
 * from it. Non-finite values from the wire are ignored rather than trusted.
 */
function getMaxPlanCashbackPoints(plan: Plan): number {
  return plan.durations.reduce((best, duration) => {
    const points = duration.cashbackPoints;
    return typeof points === "number" && Number.isFinite(points) && points > best
      ? points
      : best;
  }, 0);
}

interface TariffCardProps {
  readonly plan: Plan;
  readonly onClick: () => void;
  /** Render a selection ring + check badge (renewal tariff picker). */
  readonly selected?: boolean;
  /** Entrance-animation stagger index. */
  readonly index?: number;
}

export function TariffCard({ plan, onClick, selected, index = 0 }: TariffCardProps) {
  const { t } = useTranslation();
  // Read defensively: a screen test or an older build may paint this card with
  // a partial branding context, and the shipped behaviour — the period total —
  // is what it must get rather than a crash on the first price.
  const brandingContext = useBranding();
  const { branding, defaultCurrency, customIcons } = brandingContext;
  const priceDisplay = brandingContext.priceDisplay ?? DEFAULT_PRICE_DISPLAY;

  // With EMR on, the card's «от» must be the cheapest MONTHLY rate, not the
  // cheapest total (which is usually the one-month plan and the highest rate).
  const price = getLowestPlanPrice(plan, defaultCurrency, priceDisplay.emr ? 'monthly' : 'total');
  // A monthly rate is shown only when the section asks for it AND the chosen
  // period bills for at least a month — a 7-day plan has no honest monthly price.
  const monthlyRate = price !== null && priceDisplay.emr && showsMonthlyRate(price.days);
  const cashbackPoints = getMaxPlanCashbackPoints(plan);
  // Two facts the card never said: the second part's own allowance, and how the
  // traffic is counted (`./plan-traffic-facts`).
  const secondPartTraffic = describeSecondPartTraffic(plan.secondPart, t);
  const strategyKey = trafficStrategyKey(plan.trafficLimitStrategy);
  const customId = customIconId(plan.icon);
  const custom = customId ? customIcons.find((c) => c.id === customId) : undefined;
  const Icon = resolvePlanIcon(plan.icon, plan.type);
  const visual = resolvePlanCardStyle(String(plan.id), branding);
  const accent = visual.accent ?? branding.primary;
  const { contrast } = visual;
  const readableAccent = readablePriceColor(
    accent,
    contrast.effectiveBackground,
    contrast.foreground,
  );
  const cardStyle = {
    "--card-foreground": contrast.foreground,
    "--card-foreground-rgb": contrast.foregroundRgb,
    "--card-veil-rgb": contrast.veilRgb,
    boxShadow:
      contrast.foregroundTone === "dark"
        ? "0 20px 36px -12px rgb(0 0 0 / 0.20)"
        : "0 20px 36px -12px rgb(0 0 0 / 0.38)",
  } as CSSProperties;

  // Per-plan animated effect (opt-in). Tariff cards do NOT inherit the
  // subscription card's global effect anymore — an unset per-plan effect keeps
  // the card static. `aurora` is auto-tinted to the brand colour when no
  // explicit colorStops are pinned. Off-screen cards draw nothing, and a WebGL
  // effect additionally needs a slot from the shared context budget below.
  const auroraStops = useMemo(() => brandAuroraStops(branding.primary), [branding.primary]);
  const effect = visual.effect;
  const effectProps = useMemo<Record<string, unknown>>(() => {
    const base = visual.effectProps ?? {};
    if (effect === "aurora" && base["colorStops"] === undefined) {
      return { colorStops: auroraStops, amplitude: 1.1, blend: 0.55, speed: 0.8, ...base };
    }
    return base;
  }, [effect, visual.effectProps, auroraStops]);
  const effectOpacity = visual.effectOpacity ?? 1;
  // A per-plan uploaded image is the deliberate art for that card, so it WINS
  // over the animated shader — we don't render the effect when a custom image
  // is set (the two would fight / wash each other out). Preset pattern grains
  // (textureImage) are subtle overlays and safely sit on top of the effect.
  const showEffect = effect !== "NONE" && !visual.textureUrl;
  // `/plans` is a LIST, not a carousel: several cards are on screen at once and
  // each WebGL effect is its own context. The layer's IntersectionObserver
  // bounds that to "however many fit on this device", which on a tall viewport
  // is more than WebKit's 16-per-process pool can carry alongside the app
  // background. The slot turns that into a ceiling; a card that does not get
  // one keeps its gradient, which is the `NONE` appearance. Canvas2d effects
  // and suppressed effects claim nothing and stay on the layer's own observer.
  const { ref: effectRef, active: effectActive } = useCardEffectSlot(showEffect ? effect : "NONE");

  return (
    <motion.button
      ref={effectRef}
      type="button"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.06 }}
      onClick={onClick}
      aria-pressed={selected}
      style={cardStyle}
      className={cn(
        "@container/card group relative isolate flex min-h-[172px] w-full flex-col justify-between gap-3 [contain:paint]",
        "overflow-hidden rounded-card p-5 text-left text-[color:var(--card-foreground)] select-none",
        "transition-transform duration-150 active:scale-[0.98]",
        selected
          ? "ring-2 ring-(--brand-ink)"
          : "ring-1 ring-[rgb(var(--card-foreground-rgb)/0.12)]",
      )}
    >
      {/* Static foundation: semantic fallback canvas + per-plan gradient.
          All background layers use z-0 (NOT negative z): iOS Safari won't paint
          negative-z children inside this @container + overflow-hidden + rounded
          motion.button, so the background vanishes on iPhone. DOM order preserves
          the visual stack on every platform. (transform-gpu can't help here —
          Framer Motion owns this element's inline transform.) */}
      <div
        className="absolute inset-0 z-0"
        style={{ backgroundColor: contrast.foundation }}
      />
      <div className="absolute inset-0 z-0" style={{ backgroundImage: visual.gradient }} />
      {/* Animated effect layer (per-plan, opt-in; NONE = gradient only).
          Suppressed when the plan has a custom uploaded image so the two never
          clash. DOM order keeps it above the gradient, below the per-plan
          texture + vignette so those keep text legible. */}
      {showEffect && (
        <CardEffectLayer
          effect={effect}
          props={effectProps}
          opacity={effectOpacity}
          active={effectActive}
          className="absolute inset-0 z-0"
        />
      )}
      {/* Texture overlay: uploaded image (cover) wins over a preset pattern. */}
      {visual.textureUrl ? (
        <div
          className="absolute inset-0 z-0 bg-cover bg-center opacity-25"
          style={{ backgroundImage: `url(${visual.textureUrl})` }}
        />
      ) : visual.textureImage ? (
        <div
          className="absolute inset-0 z-0"
          style={{ backgroundImage: visual.textureImage, backgroundSize: visual.textureSize ?? undefined }}
        />
      ) : null}
      <div
        className="absolute inset-0 z-0"
        style={{ background: contrast.overlayBackground }}
      />

      {(!showEffect || !usesStudioMark(effect)) && (<CardWatermark
        preset={branding.cardLogo}
        customUrl={branding.cardLogoUrl}
        style={branding.cardLogoStyle}
        basePx={128}
        className="absolute -right-5 -bottom-7 text-[color:var(--card-foreground)] [--card-watermark-base:128px] @sm:[--card-watermark-base:144px]"
      />)}

      {/* Selection check badge */}
      {selected && (
        <span className="absolute top-3 right-3 flex h-6 w-6 items-center justify-center rounded-full bg-(--brand-primary) text-(--brand-primary-fg) shadow-md">
          <Check className="h-4 w-4" />
        </span>
      )}

      {/* Top: clean plan icon (no chip) + name + traffic/devices + description */}
      <div className="relative flex items-start gap-3.5">
        <div className="shrink-0 leading-none drop-shadow" style={{ color: readableAccent }}>
          {isEmojiIcon(plan.icon) ? (
            <EmojiText text={plan.icon} className="text-3xl leading-none" />
          ) : custom ? (
            <CustomIconView url={custom.url} color={custom.color} className="h-9 w-9" />
          ) : (
            createElement(Icon, { className: "h-8 w-8", strokeWidth: 1.75 })
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="truncate text-[17px] font-semibold tracking-wide drop-shadow">
              {hasCustomEmoji(plan.name) ? <EmojiText text={plan.name} /> : plan.name}
            </p>
            {plan.isTrial && (
              <span className="shrink-0 rounded-full border border-[rgb(var(--card-foreground-rgb)/0.12)] bg-[rgb(var(--card-veil-rgb)/0.30)] px-2 py-0.5 text-[10px] font-bold tracking-wider uppercase backdrop-blur-md">
                {t("plans.trialBadge")}
              </span>
            )}
          </div>
          <p className="mt-1 text-sm font-medium opacity-[0.85]">
            {plan.trafficLimit ? `${plan.trafficLimit} ${t("common.gb")}` : t("plans.unlimited")}
            {plan.deviceLimit ? ` · ${t("plans.devicesSuffix", { count: plan.deviceLimit })}` : ""}
          </p>
          {/* The second part of a two-part plan carries its OWN allowance on its
              own servers. Printing only the first part told the buyer half of
              what they get; nothing is printed for a plan of one part. */}
          {secondPartTraffic !== null && (
            <p className="mt-0.5 text-sm font-medium opacity-[0.85]" data-testid="plan-second-part">
              {secondPartTraffic}
            </p>
          )}
          {/* How that traffic is counted: reset monthly, weekly, daily, or not at
              all. «500 ГБ» alone left the buyer to guess which of the two it is. */}
          {strategyKey !== null && (
            <p className="mt-0.5 text-[11px] opacity-[0.60]" data-testid="plan-traffic-strategy">
              {t(strategyKey)}
            </p>
          )}
          {plan.description && (
            <p className="mt-1.5 line-clamp-2 text-[13px] leading-snug opacity-[0.70]">
              {hasCustomEmoji(plan.description) ? (
                <EmojiText text={plan.description} />
              ) : (
                plan.description
              )}
            </p>
          )}
        </div>
      </div>

      {/* Bottom: duration options (left) + cashback / lowest price (right).
          The right column is rendered unconditionally — the cashback pill has
          to survive a plan the operator priced only in the panel (no gateway
          and no display price, so `price` is null). With neither pill it is a
          zero-width empty flex box and the row is byte-identical to before.
          Both pills stay INSIDE this `relative` row on purpose: see the z-0
          note on the background layers — an element outside a content row is
          not painted on iOS Safari inside this container. */}
      <div className="relative flex items-end justify-between gap-2">
        <p className="min-w-0 truncate text-[11px] tracking-wider uppercase opacity-[0.55]">
          {t("plans.durationOptions", { count: plan.durations.length })}
        </p>
        <div className="flex shrink-0 flex-col items-end gap-0.5">
          {cashbackPoints > 0 && (
            <span
              className={cn(
                "rounded-full px-1.5 py-0.5 text-[10px] font-bold ring-1",
                contrast.foregroundTone === "dark"
                  ? "bg-amber-500/15 text-amber-800 ring-amber-700/30"
                  : "bg-amber-500/20 text-amber-300 ring-amber-400/30",
              )}
            >
              {t("plans.cashbackUpTo", { count: cashbackPoints })}
            </span>
          )}
          {price && (
            <>
              {price.discountPercent > 0 && price.discountSource !== "NONE" && (
                <div className="flex items-center gap-1.5">
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.5 text-[10px] font-bold ring-1",
                      contrast.foregroundTone === "dark"
                        ? "bg-emerald-500/15 text-emerald-800 ring-emerald-700/30"
                        : "bg-emerald-500/20 text-emerald-300 ring-emerald-400/30",
                    )}
                  >
                    −{price.discountPercent}%
                  </span>
                  <span className="text-[11px] line-through opacity-[0.45]">
                    {CURRENCY_SYMBOLS[price.currency] ?? ""}
                    {monthlyRate
                      ? effectiveMonthlyRate(price.originalAmount, price.days).toFixed(2)
                      : price.originalAmount.toFixed(2)}
                  </span>
                </div>
              )}
              <span
                className="rounded-full border px-2.5 py-0.5 text-[15px] font-bold backdrop-blur-sm drop-shadow"
                style={{
                  color: readableAccent,
                  backgroundColor: contrast.supportBackground,
                  borderColor: `rgb(${contrast.foregroundRgb} / 0.12)`,
                }}
              >
                {t("plans.from")} {CURRENCY_SYMBOLS[price.currency] ?? ""}
                {monthlyRate
                  ? effectiveMonthlyRate(price.amount, price.days).toFixed(2)
                  : price.amount.toFixed(2)}
                {monthlyRate && (
                  <span className="ml-1 text-[11px] font-normal opacity-[0.85]">
                    {t("plans.perMonth")}
                  </span>
                )}
              </span>
              {/* «Цены в кабинете» (owner, 05.12.2026): with EMR on, the rate is
                  the headline and the period's own total stays beside it unless
                  the operator removed it — the rate must be checkable. */}
              {monthlyRate ? (
                <>
                  {priceDisplay.showPeriodTotal && (
                    <span className="text-[11px] opacity-[0.60]">
                      {CURRENCY_SYMBOLS[price.currency] ?? ""}
                      {price.amount.toFixed(2)}{" "}
                      {t("plans.forPeriod", { count: periodMonths(price.days) })}
                    </span>
                  )}
                </>
              ) : (
                <span className="text-[11px] opacity-[0.60]">
                  {t("plans.fromDuration", { count: price.days })}
                </span>
              )}
            </>
          )}
        </div>
      </div>
    </motion.button>
  );
}
