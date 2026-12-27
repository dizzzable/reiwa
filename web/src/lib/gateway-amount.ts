import type { TFunction } from "i18next";
import { parseCurrencyAmount } from "@/features/renewal/renewal-review-policy";

export interface GatewayLimits {
  min: string | null;
  max: string | null;
  currency: string;
}

export function gatewayRange(t: TFunction, limits?: GatewayLimits): string | null {
  if (!limits) return null;
  const { min, max, currency } = limits;
  if (min && max) return t("purchase.gateway.range", { min, max, currency });
  if (min) return t("purchase.gateway.minimum", { min, currency });
  if (max) return t("purchase.gateway.maximum", { max, currency });
  return null;
}

function scaled(value: number | string): bigint | null {
  if (typeof value === "number") return Number.isFinite(value) ? parseCurrencyAmount(value.toFixed(8)) : null;
  return parseCurrencyAmount(value);
}

// Catalogue prices can still change with a promo. Only a final quote can
// disable the pay button. Zero never goes to a provider.
export function gatewayRefusal(
  t: TFunction,
  limits: GatewayLimits | undefined,
  amount: string | number,
  currency: string,
): string | null {
  if (!limits) return null;
  const total = scaled(amount);
  if (total === 0n) return null;
  if (total === null || currency !== limits.currency) return t("purchase.gateway.amountChanged");
  const min = limits.min ? scaled(limits.min) : null;
  const max = limits.max ? scaled(limits.max) : null;
  if (min !== null && total < min) return t("purchase.gateway.low", { min: limits.min, currency });
  if (max !== null && total > max) return t("purchase.gateway.high", { max: limits.max, currency });
  return null;
}

export function isGatewayAmountRefusal(error: unknown): boolean {
  const code = (error as { response?: { data?: { code?: unknown } } } | null)?.response?.data?.code;
  return (
    code === "GATEWAY_AMOUNT_BELOW_MIN" ||
    code === "GATEWAY_AMOUNT_ABOVE_MAX" ||
    code === "GATEWAY_LIMITS_CURRENCY_CHANGED"
  );
}
