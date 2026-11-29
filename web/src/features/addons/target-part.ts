/**
 * Which part of a subscription an add-on is for.
 *
 * A subscription issued from a plan of two parts is ONE subscription with TWO
 * Remnawave profiles — «Обычные» without a limit and «Обход» with 50 GB, say —
 * each with its own traffic. There is no «Докупить трафик» button for it:
 * traffic is topped up, and reset, through these same add-ons, and the add-on
 * has to say which part it is for.
 *
 * The panel decides which parts an item can address (`targetParts`: the parts
 * with a finite limit) and names them (`parts`, the operator's own labels). The
 * page only renders that: two parts → the customer chooses before paying; one →
 * the page says where it goes and sends it; none — every subscription of the
 * usual kind, and an older panel — and nothing is shown or sent, as before.
 *
 * Kept out of the page so the decision is tested where it is made. The shapes
 * are structural, as in `reset-traffic-policy.ts`: a function of what the
 * server said.
 */

import type { TFunction } from "i18next";

import type { AddOnTargetPart } from "@/lib/api-client";

export type { AddOnTargetPart };

export function isAddOnTargetPart(value: unknown): value is AddOnTargetPart {
  return value === "primary" || value === "secondary";
}

export interface TargetPartAddOnView {
  readonly type: string;
  readonly targetParts?: readonly unknown[] | null;
}

/**
 * The parts this add-on can be bought for, in the panel's order.
 *
 * Only for what touches traffic. Extra devices are shared by both parts, and
 * the panel never lists parts for them; should a list arrive beside one anyway,
 * asking the customer to choose a part for a device would be a question with
 * no meaning. The cabinet's server has already read the list softly — this
 * reads it again rather than trust that a build of it always will.
 */
export function targetPartsOf(addOn: TargetPartAddOnView): readonly AddOnTargetPart[] {
  if (addOn.type !== "EXTRA_TRAFFIC" && addOn.type !== "RESET_TRAFFIC") return [];
  if (!Array.isArray(addOn.targetParts)) return [];
  const parts: AddOnTargetPart[] = [];
  for (const entry of addOn.targetParts as readonly unknown[]) {
    if (isAddOnTargetPart(entry) && !parts.includes(entry)) parts.push(entry);
  }
  return parts;
}

export type TargetPartDecision =
  /** Nothing to say and nothing to send: the purchase is what it always was. */
  | { readonly kind: "none" }
  /** One part: the page says where the add-on goes, and sends it. */
  | { readonly kind: "implicit"; readonly part: AddOnTargetPart }
  /** Two parts: the customer chooses; `chosen` is `null` until they have. */
  | {
      readonly kind: "choice";
      readonly parts: readonly AddOnTargetPart[];
      readonly chosen: AddOnTargetPart | null;
    };

/**
 * What the page does about the part for this add-on, given what the customer
 * has chosen so far.
 *
 * A choice that is not one of this add-on's parts counts as not made: it is a
 * choice left over from another add-on, and it must never be sent for this one.
 * Nothing is ever chosen FOR the customer where there are two — not the first,
 * not the one with less traffic left: the money goes where they said.
 */
export function decideTargetPart(
  addOn: TargetPartAddOnView,
  chosen: AddOnTargetPart | null | undefined,
): TargetPartDecision {
  const parts = targetPartsOf(addOn);
  if (parts.length === 0) return { kind: "none" };
  if (parts.length === 1) return { kind: "implicit", part: parts[0]! };
  return { kind: "choice", parts, chosen: chosen != null && parts.includes(chosen) ? chosen : null };
}

/** The purchase may go ahead: there is no part to choose, or it has been chosen. */
export function isTargetPartSettled(decision: TargetPartDecision): boolean {
  return decision.kind !== "choice" || decision.chosen !== null;
}

/** The part the request carries, or `undefined` for a request that carries none. */
export function targetPartToSend(decision: TargetPartDecision): AddOnTargetPart | undefined {
  if (decision.kind === "implicit") return decision.part;
  if (decision.kind === "choice") return decision.chosen ?? undefined;
  return undefined;
}

/** The i18n keys of the page's own names for the parts, for when the operator's are not known. */
const FALLBACK_LABEL_KEYS: Readonly<Record<AddOnTargetPart, string>> = {
  primary: "addons.part.primary",
  secondary: "addons.part.secondary",
};

/**
 * The operator's name for a part, or `null` when the source does not give one.
 *
 * Two sources carry the names, in two shapes, and both are read as unknown:
 *  - the add-on offer: `parts: { primary: { label }, secondary: { label } }`;
 *  - a subscription of `/subscriptions/all`: `parts: [{ key, label }, …]`.
 * A blank name is no name.
 */
export function readPartLabel(parts: unknown, part: AddOnTargetPart): string | null {
  if (typeof parts !== "object" || parts === null) return null;
  const entry: unknown = Array.isArray(parts)
    ? (parts as readonly unknown[]).find(
        (candidate) =>
          typeof candidate === "object" && candidate !== null && (candidate as { key?: unknown }).key === part,
      )
    : (parts as Record<string, unknown>)[part];
  if (typeof entry !== "object" || entry === null) return null;
  const label = (entry as { label?: unknown }).label;
  if (typeof label !== "string") return null;
  const trimmed = label.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * The operator's name of the part a BOUGHT add-on went to, for «Мои опции» —
 * or `null`, and the row then says nothing about a part.
 *
 * The entitlement carries only which part (`targetPart`); the names are on the
 * subscription it belongs to (`parts[].label` of `/subscriptions/all`). Read as
 * unknown on both sides: a panel that predates the feature sends neither, a
 * subscription that is gone is not in the list, and a history row must render
 * through all of it. There is no name of the page's own here, unlike the
 * purchase: «Основная часть» beside a row would be a guess about a
 * subscription this screen knows nothing of.
 */
export function entitlementPartLabel(
  entitlement: { readonly type: string; readonly subscriptionId: string; readonly targetPart?: unknown },
  subscriptions: readonly { readonly id: string }[] | null | undefined,
): string | null {
  // Devices are shared by both parts; the panel never names a part for them.
  if (entitlement.type === "EXTRA_DEVICES") return null;
  if (!isAddOnTargetPart(entitlement.targetPart)) return null;
  const subscription = subscriptions?.find((candidate) => candidate.id === entitlement.subscriptionId);
  if (subscription === undefined) return null;
  return readPartLabel((subscription as { readonly parts?: unknown }).parts, entitlement.targetPart);
}

/**
 * The name shown for a part where one MUST be shown — a choice between two, or
 * the part a purchase is about to go to: the operator's, else the page's own
 * («Основная часть», «Вторая часть»).
 */
export function targetPartLabel(parts: unknown, part: AddOnTargetPart, t: TFunction): string {
  return readPartLabel(parts, part) ?? t(FALLBACK_LABEL_KEYS[part]);
}
