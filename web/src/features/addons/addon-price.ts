/**
 * Which price row an add-on's card shows.
 *
 * The card used to print `prices[0]` — the first row of whatever order the
 * panel's query happened to return, which is no order at all — so the same
 * add-on could read «99 ₽» on a cabinet whose currency is dollars, while the
 * very next step priced it in the gateway's own currency. Every other price in
 * the cabinet picks the cabinet's currency first; this does the same, and keeps
 * the old behaviour as the fallback for an add-on the operator priced only in
 * some other currency.
 */
export function pickAddOnPrice<T extends { readonly currency: string }>(
  prices: readonly T[],
  preferredCurrency: string,
): T | null {
  if (prices.length === 0) return null;
  return prices.find((price) => price.currency === preferredCurrency) ?? prices[0] ?? null;
}
