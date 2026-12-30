/**
 * Wheel entry icon — the cabinet's way in to the wheel of fortune.
 *
 * It hides entirely while the operator has the wheel off, which is how it
 * behaves on every install until somebody configures one: an icon that opens
 * a page saying "not available" is worse than no icon.
 *
 * A dot marks a spin waiting for the person — free or on the balance. It is
 * the only thing this button says: no counts, no odds, nothing that would
 * need to stay in step with the page behind it.
 *
 * Contests have an icon of their own (`ContestsIcon`): a different mechanic,
 * and between 29 and 30.10.2026 this one led to both — the owner caught it.
 */
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { CircleDot } from "lucide-react";

import { getWheel } from "@/lib/api-client";
import { useIconDecor } from "@/lib/icon-decor";
import { cn } from "@/lib/utils";
import { isReadDenied } from "@/lib/read-failure";
import { activityTile, TileText } from "./quick-action-style";

export function WheelIcon({ labeled = false }: { labeled?: boolean } = {}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  // Above the early return below — hook order is not linted in this tree.
  const decor = useIconDecor("wheel");

  const { data, error } = useQuery({
    queryKey: ["wheel"],
    queryFn: getWheel,
    staleTime: 60_000,
  });

  if (!data?.enabled || isReadDenied(error)) return null;
  const WheelGlyph = decor.Glyph ?? CircleDot;

  return (
    <button
      type="button"
      onClick={() => navigate("/wheel")}
      aria-label={t("wheel.title")}
      className={cn(
        labeled ? activityTile : "relative flex h-9 w-9 items-center justify-center rounded-[var(--radius-pill)] border border-[color:var(--color-border-soft)] bg-[color:var(--color-surface)] text-[color:var(--brand-muted-foreground)] transition-all hover:bg-[color:var(--color-surface-high)] hover:text-[color:var(--brand-foreground)]",
        decor.effectClass,
      )}
      style={decor.wrapperStyle}
    >
      <WheelGlyph className="h-4 w-4" style={decor.glyphStyle} />
      {labeled && <TileText label={t("wheel.title")}
        detail={data.canSpin ? t("activity.spins", { amount: Math.max(1, (data.spinBalance ?? 0) + Number(!!data.freeSpin?.available)) }) : t("activity.wheelInfo")} />}
      {data.canSpin ? (
        <span aria-hidden data-ready-reward="" className="absolute right-1 top-1 flex h-2 w-2">
          <span className="absolute inline-flex h-full w-full rounded-full bg-(--brand-ink) opacity-60 motion-safe:animate-ping" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-(--brand-ink)" />
        </span>
      ) : null}
    </button>
  );
}
