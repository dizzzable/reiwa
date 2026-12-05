/**
 * Whether a partner balance can pay a given sum.
 *
 * The panel takes a partner-balance payment only for an ACTIVE partner whose
 * balance payments are switched on, in the balance's own currency, and only for
 * a sum the balance covers (`partner-balance-payment.service.ts`). The cabinet
 * decides the same thing before it offers the button — in a currency it would
 * refuse anyway, the button is a dead end that costs a password-recovery hold
 * notice to explain.
 *
 * `balance` is in the currency's minor units (kopecks) and the sum arrives as a
 * major-unit price, so the comparison rounds the way the panel does.
 */
export interface PartnerBalanceSource {
  readonly isActive: boolean;
  readonly balancePaymentEnabled: boolean;
  /** `null` on a partner with no balance currency set — nothing to compare with. */
  readonly balanceCurrency: string | null;
  /** Minor units of `balanceCurrency`. */
  readonly balance: number;
}

export function canPayWithPartnerBalance(
  partner: PartnerBalanceSource | null | undefined,
  amount: number,
  currency: string,
): boolean {
  if (partner === null || partner === undefined) return false;
  if (!partner.isActive || !partner.balancePaymentEnabled) return false;
  if (partner.balanceCurrency !== currency) return false;
  if (!Number.isFinite(amount) || amount <= 0) return false;
  return partner.balance >= Math.round(amount * 100);
}
