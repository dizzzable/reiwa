/**
 * Contests entry icon — the cabinet's way in to «Конкурсы».
 *
 * A mechanic of its own, beside the wheel and not inside it (the owner,
 * 30.10.2026): contests come and go, the wheel stays. So the icon is there
 * only while a contest runs, and gone the rest of the time — an icon that
 * opens «Сейчас конкурсов нет» is worse than no icon. A finished contest's
 * result is still one tap away from the notice that announced it.
 *
 * A dot marks a draw the person can still enter, in the brand ink and
 * rippling like the bell's badge (still under reduced motion). It used to ask
 * for `--brand-accent`, which nothing sets, so it was amber on every theme.
 * A leaderboard takes everybody in by itself, so it never asks for a tap and
 * never lights it.
 */
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { Trophy } from "lucide-react";

import { getContestIndicators } from "@/lib/api-client";
import { useIconDecor } from "@/lib/icon-decor";
import { cn } from "@/lib/utils";
import { isReadDenied } from "@/lib/read-failure";
import { activityTile, TileText } from "./quick-action-style";

export function ContestsIcon({ labeled = false, includeHistory = false }: { labeled?: boolean; includeHistory?: boolean } = {}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  // Above the early return below — hook order is not linted in this tree.
  const decor = useIconDecor("contests");

  const contests = useQuery({
    queryKey: ["contests", "icon"],
    queryFn: getContestIndicators,
    staleTime: 60_000,
  });

  const running = (contests.data ?? []).filter((contest) => contest.status === "ACTIVE");
  const history = (labeled || includeHistory) && contests.data?.some(item => item.status === "DRAWN" || item.status === "CANCELLED");
  if (isReadDenied(contests.error) || (!history && running.length === 0)) return null;
  const open = running.some((contest) => !contest.entered && contest.closed === null);
  const Glyph = decor.Glyph ?? Trophy;

  return (
    <button
      type="button"
      onClick={() => navigate("/events")}
      aria-label={t("events.title")}
      className={cn(
        labeled ? activityTile : "relative flex h-9 w-9 items-center justify-center rounded-[var(--radius-pill)] border border-[color:var(--color-border-soft)] bg-[color:var(--color-surface)] text-[color:var(--brand-muted-foreground)] transition-all hover:bg-[color:var(--color-surface-high)] hover:text-[color:var(--brand-foreground)]",
        decor.effectClass,
      )}
      style={decor.wrapperStyle}
    >
      <Glyph className="h-4 w-4" style={decor.glyphStyle} />
      {labeled && <TileText label={t("events.title")}
        detail={running.length ? t("activity.contests", { amount: running.length }) : t("activity.results")} />}
      {open ? (
        <span aria-hidden data-ready-reward="" className="absolute right-1 top-1 flex h-2 w-2">
          <span className="absolute inline-flex h-full w-full rounded-full bg-(--brand-ink) opacity-60 motion-safe:animate-ping" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-(--brand-ink)" />
        </span>
      ) : null}
    </button>
  );
}
