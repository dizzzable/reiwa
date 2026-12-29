import type { TFunction } from "i18next";
import type { ReferralSummary } from "@/types/api";

export function referralTerms(summary: ReferralSummary | undefined, t: TFunction) {
  const program = summary?.program;
  if (!program?.enabled || summary?.programAvailable === false) return [];
  return [program.reward, program.secondReward].flatMap((reward, i) => {
    if (!reward || !Number.isFinite(reward.amount) || reward.amount <= 0 ||
        !["POINTS", "EXTRA_DAYS"].includes(reward.type)) return [];
    return [{
      id: i + 1,
      label: i === 0 ? t("referrals.directRate") : t("referrals.indirectRate"),
      value: t(reward.type === "POINTS" ? "referrals.amountPoints" : "purchase.duration.days", {
        count: reward.amount,
      }),
    }];
  });
}

export function exchangeValue(t: TFunction, type: string, count: number): string {
  if (type === "SUBSCRIPTION_DAYS") return t("purchase.duration.days", { count });
  if (type === "GIFT_SUBSCRIPTION") return t("pointsExchange.codes", { count });
  return [String(count), t(`pointsExchange.types.${type}.unit`, { defaultValue: "" })].join(" ").trim();
}

export function exchangeRate(t: TFunction, type: string, cost: number): string {
  return t("pointsExchange.rate", {
    cost: t("referrals.amountPoints", { count: cost }),
    value: exchangeValue(t, type, 1),
  });
}
