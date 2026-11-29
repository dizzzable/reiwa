/**
 * SubscriptionPartRows
 * ────────────────────
 * The traffic of a subscription of two parts: one row per part — the operator's
 * caption on the left, what is used of what on the right, a thin bar under it.
 * It takes the place of the single «Трафик» line wherever a subscription's
 * traffic is shown, and only for a subscription that HAS parts
 * (`readSubscriptionParts`); every other one keeps the line it always had.
 *
 * The three states are the owner's approved mock, variant A:
 *
 *   no cap   — a dashed line where the bar would be, «∞» and how much was used;
 *   capped   — a bar filling up, in the warning colour from 80%;
 *   spent    — a full bar in the danger colour and «трафик закончился». That
 *              part's servers are off and the other part still works, which is
 *              exactly what two rows can say and one line could not.
 *
 * There is no «докупить» here on purpose: topping a part up goes through
 * «Доп. услуги», and a second way to buy the same thing is a second price to
 * keep in step.
 *
 * ── One drawing, three surfaces ─────────────────────────────────────────────
 *
 * The rows sit on three different grounds, and none of them may borrow
 * another's colours:
 *
 *   card  — the home card. The operator picks its artwork, so its text and its
 *           urgency colours are the frame's own contrast-checked variables
 *           (`--card-foreground-rgb`, `--card-warning`, `--card-danger`).
 *   tile  — the picker tile, which lays a dark veil over the artwork and is
 *           white-on-dark under every theme.
 *   theme — a surface of the operator's theme, which may be LIGHT: the brand
 *           colour goes through `--brand-ink`, and the fixed amber and red come
 *           in pairs, a darker shade for a light ground.
 *
 * Colours are classes, never inline styles: an inline colour cannot follow the
 * scheme. The bar's width is the one inline style, and its transition is off
 * under `prefers-reduced-motion`.
 */
import { useTranslation } from "react-i18next";
import { Infinity as InfinityIcon } from "lucide-react";

import {
  formatGigabytes,
  partFallbackLabelKey,
  type SubscriptionPartTone,
  type SubscriptionPartsView,
  type SubscriptionPartView,
} from "@/lib/subscription-parts";
import { cn, getActiveLocale } from "@/lib/utils";

export type PartRowsSurface = "card" | "tile" | "theme";

interface SurfaceStyle {
  /** Around both rows. */
  readonly rows: string;
  /** Around one row: its line of text and its bar. */
  readonly row: string;
  readonly label: string;
  readonly value: string;
  /**
   * «трафик закончился». On the home card it is in the card's own text colour,
   * not the danger colour the bar under it takes: the text colour is the one
   * checked against the operator's artwork, and red words on a green card —
   * the default one — sat at about 2:1.
   */
  readonly spent: string;
  /**
   * The figures beside «трафик закончился» — only where there is room for
   * both. On a phone the words and the full bar already say it, and the
   * figures would squeeze the caption down to a letter: measured at 280px, the
   * three together left «О…». The home card asks its own width (a container
   * query), a theme surface the viewport's.
   */
  readonly spentFigures: string;
  readonly track: string;
  readonly dash: string;
  readonly fill: Readonly<Record<SubscriptionPartTone, string>>;
}

const SURFACES: Readonly<Record<PartRowsSurface, SurfaceStyle>> = {
  card: {
    rows: "space-y-1.5",
    row: "space-y-[3px]",
    label: "text-[10px] leading-[14px] font-medium tracking-wider uppercase",
    value: "text-[11px] leading-[14px] font-semibold",
    spent: "text-[10px] leading-[14px] font-bold tracking-wider uppercase",
    spentFigures: "hidden @sm:inline",
    track: "bg-[rgb(var(--card-foreground-rgb)/0.24)]",
    dash: "border-[rgb(var(--card-foreground-rgb)/0.55)]",
    fill: {
      calm: "bg-[rgb(var(--card-foreground-rgb)/0.85)]",
      warning: "bg-[color:var(--card-warning)]",
      spent: "bg-[color:var(--card-danger)]",
    },
  },
  tile: {
    rows: "space-y-1.5",
    row: "space-y-1",
    label: "text-[10px] leading-[14px] text-white/60",
    value: "text-[10px] leading-[14px] text-white/75",
    spent: "text-[10px] leading-[14px] font-semibold text-red-300",
    spentFigures: "hidden",
    track: "bg-black/35",
    dash: "border-white/40",
    fill: { calm: "bg-white/85", warning: "bg-amber-400", spent: "bg-red-400" },
  },
  theme: {
    rows: "space-y-2.5",
    row: "space-y-1.5",
    label: "text-xs text-[color:var(--brand-muted-foreground)]",
    value: "text-xs font-semibold",
    spent: "text-xs font-semibold text-red-600 dark:text-red-400",
    spentFigures: "hidden sm:inline",
    track: "bg-(--brand-ink)/15",
    dash: "border-(--brand-ink)/45",
    fill: { calm: "bg-(--brand-ink)", warning: "bg-amber-500", spent: "bg-red-500" },
  },
};

export interface SubscriptionPartRowsProps {
  /** Both parts, the primary first — what `readSubscriptionParts` answered. */
  readonly parts: SubscriptionPartsView;
  readonly surface: PartRowsSurface;
  readonly className?: string;
}

export function SubscriptionPartRows({ parts, surface, className }: SubscriptionPartRowsProps) {
  const style = SURFACES[surface];
  return (
    <div className={cn(style.rows, className)} data-traffic-parts="">
      {parts.map((part) => (
        <PartRow key={part.key} part={part} style={style} />
      ))}
    </div>
  );
}

function PartRow({ part, style }: { readonly part: SubscriptionPartView; readonly style: SurfaceStyle }) {
  const { t } = useTranslation();
  const locale = getActiveLocale();
  const gb = t("common.gb");
  // The caption is the operator's. A part that came without one still has to be
  // told from the other, so it is numbered.
  const label = part.label.length > 0 ? part.label : t(partFallbackLabelKey(part.key));
  const spent = part.tone === "spent";
  // `null` usage is "not known", and stays an em dash: a zero would be a claim.
  const used = part.used === null ? null : formatGigabytes(part.used, locale);
  const figures =
    part.limit === null ? null : `${used ?? "—"} / ${formatGigabytes(part.limit, locale)} ${gb}`;

  return (
    <div
      className={style.row}
      data-traffic-part={part.key}
      data-traffic-part-tone={part.tone}
      {...(part.limit === null ? { "data-traffic-part-unlimited": "" } : {})}
    >
      <div className="flex items-center justify-between gap-2">
        <span className={cn("min-w-0 truncate", style.label)}>{label}</span>
        {spent ? (
          <span className="flex shrink-0 items-center gap-1.5">
            <span className={style.spent} data-traffic-part-spent="">
              {t("subscriptionParts.spent")}
            </span>
            {figures !== null ? (
              <span className={cn("tabular-nums", style.value, style.spentFigures)}>{figures}</span>
            ) : null}
          </span>
        ) : figures !== null ? (
          <span className={cn("shrink-0 tabular-nums", style.value)}>{figures}</span>
        ) : (
          // «∞ 35,2 ГБ»: the sign says "no cap", the figure is what went
          // through anyway. The words are for a screen reader, as on the card
          // of an ordinary unlimited subscription.
          <span className={cn("shrink-0 tabular-nums", style.value)}>
            <span aria-hidden="true" className="flex items-center gap-1">
              <InfinityIcon className="size-3.5" strokeWidth={2.25} />
              {used !== null ? `${used} ${gb}` : null}
            </span>
            <span className="sr-only">
              {used === null
                ? t("subscriptionParts.unlimited")
                : t("subscriptionParts.unlimitedUsed", { value: `${used} ${gb}` })}
            </span>
          </span>
        )}
      </div>
      {part.progress === null ? (
        // No cap, nothing to fill: a dashed line in the bar's place, the same
        // height, so the two rows stay level.
        <div aria-hidden="true" className="flex h-1 items-center">
          <div className={cn("w-full border-t-[3px] border-dashed", style.dash)} />
        </div>
      ) : (
        <div aria-hidden="true" className={cn("h-1 w-full overflow-hidden rounded-full", style.track)}>
          <div
            className={cn(
              "h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none",
              style.fill[part.tone],
            )}
            style={{ width: `${part.progress * 100}%` }}
          />
        </div>
      )}
    </div>
  );
}
