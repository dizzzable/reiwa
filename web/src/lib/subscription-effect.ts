import type { Branding } from "../types/branding";
import { isKnownCardEffect } from "../components/reactbits/card-effect-catalog";

/** A plan follows the subscription through reordering. Slot gradients stay positional. */
export function subscriptionEffect(branding: Branding, planId: string | null | undefined, index?: number) {
  const styles = branding.planCardStyles;
  const rule = planId && styles && Object.hasOwn(styles, planId)
    ? styles[planId]?.subscriptionEffect
    : undefined;
  if (rule && (rule.cardEffect === "NONE" || isKnownCardEffect(rule.cardEffect))) return rule;
  const slot = index === undefined ? undefined : branding.cardEffectsByIndex?.[index];
  return slot?.mode === "override" ? slot : undefined;
}
