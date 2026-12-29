/**
 * ReferralsPage
 * ─────────────
 * User-facing referral program page. Layout:
 *   1. Invite link hero (copy / share / QR).
 *   2. Three stat cards: Invited | Points | Info.
 *   3. Bottom sheets for details (opened on card tap).
 */

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Info, Star, Users } from "lucide-react";
import { useTranslation } from "react-i18next";

import { getReferralSummary, getInviteCapacity } from "@/lib/api-client";
import { useBranding } from "@/lib/branding-provider";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";

import { referralTerms } from "./reward-terms";
import { ShareLinksHero } from "./components/share-links-hero";
import { useShareLinks } from "./use-share-links";
import { StatRow } from "./components/stat-row";
import { InvitedUsersList } from "./components/invited-users-list";
import { PointsHistoryDialog } from "./components/points-history-dialog";

type ActiveSheet = "invited" | "points" | "info" | null;

export default function ReferralsPage() {
  const { t } = useTranslation();
  const { branding } = useBranding();
  const [activeSheet, setActiveSheet] = useState<ActiveSheet>(null);

  const { data: summary, isLoading } = useQuery({
    queryKey: ["referrals", "summary"],
    queryFn: getReferralSummary,
    staleTime: 30_000,
  });

  const { data: capacity } = useQuery({
    queryKey: ["referrals", "invite-capacity"],
    queryFn: getInviteCapacity,
    staleTime: 30_000,
  });

  // Both links, with a code the platform admits — under «только по
  // приглашениям» that is a single-use invite, not the permanent code.
  const shareLinks = useShareLinks();

  const terms = referralTerms(summary, t);
  const unavailable = summary?.program?.enabled === false || summary?.programAvailable === false;
  const totalInvited = summary?.totalReferrals ?? 0;
  const qualified = summary?.qualifiedReferrals ?? 0;
  const pointsBalance = summary?.pointsBalance ?? (summary && "points" in summary && typeof summary.points === "number" ? summary.points : 0);

  if (isLoading) {
    return (
      <div className="space-y-4 px-5 pt-10">
        <Skeleton className="h-20 w-full rounded-2xl" />
        <div className="space-y-2.5">
          <Skeleton className="h-16 w-full rounded-2xl" />
          <Skeleton className="h-16 w-full rounded-2xl" />
          <Skeleton className="h-16 w-full rounded-2xl" />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-full pb-6">
      {/* Header */}
      <div className="px-5 pt-[calc(2.5rem+var(--page-safe-top))] pb-4">
        <h1 className="text-lg font-semibold">{t("referrals.title")}</h1>
        <p className="text-xs text-muted-foreground">{t(unavailable ? "referrals.unavailable" : "referrals.subtitle")}</p>
      </div>

      {/* Invite link hero */}
      {(!unavailable || summary?.admissionRequiresInvite) && (
        <ShareLinksHero links={shareLinks} brandName={branding.brandName} />
      )}

      {/* Stat rows — each metric on its own full-width line */}
      <div className="mx-5 mt-5 space-y-2.5">
        <StatRow
          icon={Users}
          iconColor="var(--brand-ink)"
          value={totalInvited}
          label={t("referrals.invited")}
          sublabel={`${qualified} ${t("referrals.qualified").toLowerCase()}`}
          onClick={() => setActiveSheet("invited")}
        />
        <StatRow
          icon={Star}
          iconColor="var(--brand-ink)"
          value={pointsBalance}
          label={t("referrals.points")}
          sublabel={t("referrals.pointsBalance")}
          onClick={() => setActiveSheet("points")}
        />
        <StatRow
          icon={Info}
          iconColor="var(--brand-ink)"
          label={t("referrals.howItWorks")}
          sublabel={t("referrals.howItWorksSub")}
          onClick={() => setActiveSheet("info")}
        />
      </div>

      {/* Invited users */}
      <div className="mx-5 mt-5">
        <InvitedUsersList />
      </div>

      {/* Detail dialogs (centered) */}
      <Dialog open={activeSheet === "invited"} onOpenChange={(open) => !open && setActiveSheet(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{t("referrals.invited")}</DialogTitle>
            <DialogDescription>{t("referrals.qualifiedHint")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-1">
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl border border-[var(--color-border-soft)] bg-[var(--color-surface)] p-4 text-center">
                <p className="text-2xl font-bold">{totalInvited}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{t("referrals.invited")}</p>
              </div>
              <div className="rounded-2xl border border-[var(--color-border-soft)] bg-[var(--color-surface)] p-4 text-center">
                <p className="text-2xl font-bold">{qualified}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{t("referrals.qualified")}</p>
              </div>
            </div>
            {capacity && capacity.totalSlots !== null && (
              <div className="rounded-2xl border border-[var(--color-border-soft)] bg-[var(--color-surface)] p-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs text-muted-foreground">{t("referrals.inviteSlots")}</p>
                  <p className="text-sm font-semibold">
                    {capacity.usedSlots} / {capacity.totalSlots}
                  </p>
                </div>
                <p className="mt-1 text-[11px] text-[var(--brand-muted-foreground)]">
                  {capacity.remainingSlots !== null && capacity.remainingSlots > 0
                    ? t("referrals.inviteSlotsRemaining", { count: capacity.remainingSlots })
                    : t("referrals.inviteSlotsFull")}
                </p>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <PointsHistoryDialog
        open={activeSheet === "points"}
        onOpenChange={(open) => !open && setActiveSheet(null)}
        balance={pointsBalance}
        cashbackEnabled={summary?.cashbackEnabled === true}
        showExchangeButton
      />

      <Dialog open={activeSheet === "info"} onOpenChange={(open) => !open && setActiveSheet(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{t("referrals.howItWorks")}</DialogTitle>
            <DialogDescription>{t("referrals.howItWorksSub")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-1">
            {terms.length > 0 && (
              <dl className="divide-y divide-[var(--color-border-soft)] rounded-[var(--radius-card)] border border-[var(--color-border-soft)] bg-[var(--color-surface-high)] px-3">
                {terms.map(({ id, label, value }) => (
                  <div key={id} className="flex flex-wrap items-baseline justify-between gap-2 py-3 text-sm">
                    <dt className="flex-1">{label}</dt>
                    <dd className="font-semibold tabular-nums text-[var(--brand-ink-text)]">{value}</dd>
                  </div>
                ))}
              </dl>
            )}
            {unavailable && <p className="text-sm text-[var(--brand-muted-foreground)]">{t("referrals.unavailable")}</p>}
            {!unavailable && (terms.length ? [1, 2, 3] : [1, 2]).map((step) => (
              <div key={step} className="flex items-start gap-3">
                <div
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold"
                  style={{
                    backgroundColor: "color-mix(in oklab, var(--brand-ink) 15%, transparent)",
                    color: "var(--brand-ink-text)",
                  }}
                >
                  {step}
                </div>
                <p className="text-sm leading-relaxed text-[var(--brand-muted-foreground)]">
                  {step === 3 ? t("referrals.qualification") : t(`referrals.step${step}`)}
                </p>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
