import { formatPartnerMoney, type WithdrawalBlock } from "../partner-withdraw-policy";

export function withdrawalBlockText(
  block: Exclude<WithdrawalBlock, { kind: "hold" }>,
  t: (key: string, options?: Record<string, unknown>) => string,
  currency: string | null,
): string {
  switch (block.kind) {
    case "invitedOnly":
      return t("partnerWithdraw.refused.invitedOnly");
    case "inactive":
      return t("partnerWithdraw.refused.inactive");
    case "empty":
      return t("partnerWithdraw.empty");
    case "belowMinimum":
      return t("partnerWithdraw.belowMinimum", {
        min: formatPartnerMoney(block.minimum, currency),
        balance: formatPartnerMoney(block.balance, currency),
      });
  }
}
