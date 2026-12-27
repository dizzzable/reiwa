import { PARTNER_WITHDRAWAL_METHODS, type PartnerWithdrawalMethod } from "@/lib/api-client/partner";

export function isKnownWithdrawalMethod(method: string): method is PartnerWithdrawalMethod {
  return (PARTNER_WITHDRAWAL_METHODS as readonly string[]).includes(method);
}
