/**
 * The two facts about a plan's traffic that the card never said.
 *
 *   - HOW it is counted: reset monthly, weekly, daily, or never. The panel
 *     publishes the strategy on the public catalog and the cabinet declared it
 *     and never drew it, so «500 ГБ» could mean «500 every month» or «500 for
 *     the whole term» and the buyer had to guess.
 *   - HOW MUCH there is, when the plan is one of TWO parts: each part carries
 *     its own allowance, and printing only the first told the buyer half of what
 *     they get.
 *
 * Both are read through here so the tariff card and the review rows agree.
 */
import type { PlanSecondPart } from "@/types/api";

/** The i18n key for a traffic strategy, or `null` for one this build does not know. */
export function trafficStrategyKey(strategy: string | null | undefined): string | null {
  switch (strategy) {
    case "NO_RESET":
      return "plans.trafficStrategy.noReset";
    case "DAY":
      return "plans.trafficStrategy.day";
    case "WEEK":
      return "plans.trafficStrategy.week";
    case "MONTH":
      return "plans.trafficStrategy.month";
    case "MONTH_ROLLING":
      return "plans.trafficStrategy.monthRolling";
    default:
      // An unknown value is a panel newer than this cabinet: say nothing rather
      // than print a sentence that is not true of this plan.
      return null;
  }
}

/** The second part's traffic, named by the operator's own caption for its servers. */
export function describeSecondPartTraffic(
  secondPart: PlanSecondPart | null | undefined,
  t: (key: string, options?: Record<string, unknown>) => string,
): string | null {
  if (secondPart === null || secondPart === undefined) return null;
  const traffic =
    secondPart.trafficLimit === null
      ? t("plans.unlimited")
      : `${secondPart.trafficLimit} ${t("common.gb")}`;
  return t("plans.secondPartTraffic", { servers: secondPart.serverLabel, traffic });
}
