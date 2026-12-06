/**
 * Add-ons namespace — optional extras (extra traffic / extra devices)
 * an operator attaches to plans. Surfaced on the SPA purchase flow so
 * a user can top up a subscription beyond its base plan limits.
 */
import { z } from 'zod';

import type { AdminTransport } from '../transport.js';
import type { UserIdentity } from './subscription.js';

export interface AddOnPrice {
  readonly id: string;
  readonly currency: string;
  readonly price: string;
}

export interface AddOn {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly type: 'EXTRA_TRAFFIC' | 'EXTRA_DEVICES';
  readonly icon: string | null;
  readonly value: number;
  readonly isActive: boolean;
  readonly orderIndex: number;
  readonly applicablePlanIds: readonly string[];
  readonly prices: readonly AddOnPrice[];
}

// ── v2 subscription-scoped eligibility contract (runtime-validated) ──────────
// Mirrors the rezeis `AddOnEligibilityResult` (contract v2). Validated with Zod
// so a malformed upstream payload fails loudly instead of silently flowing an
// untyped shape to the client — and an upstream OUTAGE (transport error) is NOT
// collapsed into an empty catalog (the error propagates).

const addOnPriceSchema = z.object({
  currency: z.string(),
  price: z.string(),
});

// ── The parts of a subscription issued from a plan of two parts ──────────────
// Such a subscription is ONE subscription with TWO Remnawave profiles («Обычные»
// without a limit and «Обход» with 50 GB, say), each with its own traffic. An
// add-on that tops traffic up, or resets it, therefore has to say WHICH part it
// is for. A subscription of the usual kind carries none of this: every key below
// is then absent, and the cabinet behaves exactly as it did before.

export const ADD_ON_TARGET_PARTS = ['primary', 'secondary'] as const;

export type AddOnTargetPart = (typeof ADD_ON_TARGET_PARTS)[number];

/** Exactly one of the two part names — the only values that ever travel to the panel. */
export function isAddOnTargetPart(value: unknown): value is AddOnTargetPart {
  return value === 'primary' || value === 'secondary';
}

/**
 * The parts an offer item can address, as the panel listed them: the two names
 * this build knows, each once, in the panel's order.
 *
 * Read softly, and by member rather than by the whole list. Whatever is not a
 * list, and a list with nothing readable in it, is "not said" — the item is then
 * bought as on a subscription of one part, and the panel decides. A member this
 * build cannot read (a later panel's third part) is dropped and the rest kept:
 * refusing the list for it would leave the customer with a refusal to «choose a
 * part» on a screen that offers none.
 */
function readTargetParts(value: unknown): AddOnTargetPart[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const parts: AddOnTargetPart[] = [];
  for (const entry of value) {
    if (isAddOnTargetPart(entry) && !parts.includes(entry)) parts.push(entry);
  }
  return parts.length > 0 ? parts : undefined;
}

const targetPartsSchema = z.unknown().transform(readTargetParts).optional();

const subscriptionPartSchema = z.object({
  // The operator's own name for the part (up to 24 characters, may hold an emoji).
  label: z.string(),
  // The part has a traffic limit: only such a part can be topped up or reset.
  finite: z.boolean(),
});

const subscriptionPartsSchema = z.object({
  primary: subscriptionPartSchema,
  secondary: subscriptionPartSchema,
});

const eligibilityInfoSchema = z.object({
  eligible: z.literal(true),
  activation: z.enum(['NOW', 'TERM_START']),
  // NULLABLE, because `RESET_TRAFFIC` grants nothing and so has no lifetime.
  // Left as a bare `z.string()` this schema would have REFUSED the whole
  // eligibility response the moment an operator created a reset add-on — and
  // the cabinet's options screen would have gone blank for every customer, not
  // just for the one add-on it could not read. This repository has paid for
  // that exact shape before, parsing a healthy panel's response with a schema
  // from the wrong era.
  expiresAt: z.string().nullable(),
  // Whether the purchase is recorded with an end — at `expiresAt` — or is the
  // panel's permanent increment (stage 2 off, and the like): the only licence
  // the cabinet has to say «Действует до …». Optional: a panel older than the
  // field (0.9.7.68) sends none, and must then read as "no date to promise",
  // not blank the screen. Kept here because the parse strips unknown keys.
  dated: z.boolean().optional(),
  explanationCode: z.string(),
  // Which bound `expiresAt` is — Remnawave's traffic reset, or the end of the
  // subscription when that comes first — and the reset instant itself, the
  // moment the customer is shown («до сброса трафика 01.10 в 03:20»); plus
  // whether that reset is less than a day away, for the warning before the
  // payment. Kept here because the parse strips unknown keys: without them the
  // SPA would never see a bound and would keep the old wording forever.
  //
  // Optional, for a panel that predates them. And `.catch`, unlike the fields
  // above: these only change WORDS, so a value this build cannot read — a later
  // panel's third bound, say — must read as "not said", never refuse the whole
  // answer and blank the options screen for every customer.
  endsBound: z.enum(['reset', 'subscription_end']).nullable().optional().catch(undefined),
  nextResetAt: z.string().nullable().optional().catch(undefined),
  resetSoon: z.boolean().optional().catch(undefined),
});

const eligibleAddOnSchema = z.object({
  id: z.string(),
  revision: z.number(),
  name: z.string(),
  description: z.string().nullable(),
  type: z.enum(['EXTRA_TRAFFIC', 'EXTRA_DEVICES', 'RESET_TRAFFIC']),
  icon: z.string().nullable(),
  value: z.number(),
  lifetime: z.enum(['UNTIL_NEXT_RESET', 'UNTIL_SUBSCRIPTION_END']),
  eligibility: eligibilityInfoSchema,
  /**
   * `RESET_TRAFFIC` only; absent or null on every other type.
   *
   * Optional as well as nullable so a cabinet build can meet a backend that
   * predates the field — the two ship as separate images, and a required key
   * here would blank the screen against an older panel rather than simply
   * showing a price.
   */
  freeAllowance: z
    .object({
      freeUsesPerTerm: z.number(),
      freeRemaining: z.number(),
      isFree: z.boolean(),
    })
    .nullable()
    .optional(),
  /**
   * `EXTRA_TRAFFIC` and `RESET_TRAFFIC` on a subscription of two parts: the
   * parts with a finite limit this item can be bought for. Absent everywhere
   * else — a subscription of one part, an older panel, and `EXTRA_DEVICES`
   * always (devices are shared by both parts). Named here because the parse
   * strips unknown keys: without it the page could never ask which part.
   */
  targetParts: targetPartsSchema,
  prices: z.array(addOnPriceSchema),
});

const addOnEligibilityResultSchema = z.object({
  contractVersion: z.literal(2),
  availability: z.enum(['AVAILABLE', 'EMPTY']),
  target: z
    .object({ subscriptionId: z.string(), termId: z.string(), planId: z.string() })
    .nullable(),
  addOns: z.array(eligibleAddOnSchema),
  // The operator's «Часовой пояс» (IANA) every date above is shown in; `null`
  // when none is set, which means UTC. Words only, so read softly, as above.
  displayTimeZone: z.string().nullable().optional().catch(undefined),
  // The two parts of a subscription issued from a plan of two parts, by the
  // names the operator gave them; absent for every other subscription. Words
  // only, so read softly again: an unreadable block is "not said" — the page
  // then names the parts in its own words — and never a blank options screen.
  parts: subscriptionPartsSchema.optional().catch(undefined),
});

export type AddOnEligibilityResult = z.infer<typeof addOnEligibilityResultSchema>;
export type EligibleAddOn = z.infer<typeof eligibleAddOnSchema>;

const checkoutResultSchema = z.object({
  paymentId: z.string(),
  transactionStatus: z.string(),
  gatewayType: z.string(),
  purchaseType: z.string(),
  amount: z.string(),
  currency: z.string(),
  checkoutUrl: z.string().nullable(),
  providerMode: z.string(),
  createdAt: z.string(),
});

export type AddOnCheckoutResult = z.infer<typeof checkoutResultSchema>;

/** {@link AddOnsNamespace.purchaseWithPartnerBalance}: the checkout's selection, no gateway, a key required. */
export interface AddOnPartnerBalancePurchaseInput {
  readonly identity: UserIdentity;
  readonly addOnId: string;
  readonly subscriptionId: string;
  readonly idempotencyKey: string;
  readonly channel?: string;
  readonly expectedAddOnRevision?: number;
  readonly contractVersion?: number;
  readonly targetPart?: AddOnTargetPart;
}

export interface AddOnPurchaseInput {
  readonly identity: UserIdentity;
  readonly addOnId: string;
  readonly subscriptionId: string;
  readonly gatewayType: string;
  readonly channel?: string;
  readonly successUrl?: string | null;
  readonly failUrl?: string | null;
  /** v2: pinned catalog revision — a stale composition is rejected upstream. */
  readonly expectedAddOnRevision?: number;
  /** v2: per-intent idempotency key forwarded to the upstream checkout. */
  readonly idempotencyKey?: string;
  /** v2: contract version the client composed against. */
  readonly contractVersion?: number;
  /**
   * Which part of a subscription of two parts the add-on is bought for. Absent
   * for a subscription of one part, and wherever the panel can infer it (an
   * item with a single target part).
   */
  readonly targetPart?: AddOnTargetPart;
}

export class AddOnsNamespace {
  constructor(private readonly transport: AdminTransport) {}

  /**
   * Active add-ons applicable to a given plan (empty `applicablePlanIds`
   * upstream means "all plans"). Used by the purchase flow.
   */
  listForPlan(planId: string): Promise<readonly AddOn[]> {
    return this.transport.request<readonly AddOn[]>(
      'GET',
      `/api/internal/add-ons/plan/${encodeURIComponent(planId)}`,
    );
  }

  /**
   * v2 subscription-scoped eligibility. The backend is the authority: it
   * computes eligibility against the subscription's active term baseline and
   * returns only eligible add-ons with server-resolved prices. The response is
   * runtime-validated; a transport error (upstream outage) propagates and is
   * never masked as an empty catalog.
   *
   * The caller identity is forwarded so the backend can scope the subscription
   * to its owner (a foreign subscriptionId resolves to a 404, never another
   * user's eligibility).
   */
  async listForSubscription(
    subscriptionId: string,
    identity?: UserIdentity,
  ): Promise<AddOnEligibilityResult> {
    const params = new URLSearchParams();
    if (typeof identity?.userId === 'string' && identity.userId.length > 0) {
      params.set('userId', identity.userId);
    }
    if (typeof identity?.telegramId === 'string' && identity.telegramId.length > 0) {
      params.set('telegramId', identity.telegramId);
    }
    const query = params.toString();
    const raw = await this.transport.request<unknown>(
      'GET',
      `/api/internal/add-ons/subscriptions/${encodeURIComponent(subscriptionId)}${
        query.length > 0 ? `?${query}` : ''
      }`,
    );
    return addOnEligibilityResultSchema.parse(raw);
  }

  /**
   * Takes a FREE traffic reset from the subscription's allowance.
   *
   * Not a checkout, and deliberately a different call: a free reset mints no
   * transaction, chooses no gateway and settles nothing. The backend re-checks
   * the allowance itself — the offer's `freeAllowance` is what the screen shows,
   * never what it decides, so two open tabs cannot each spend the last free use.
   *
   * `targetPart` names the part of a subscription of two parts whose traffic is
   * reset. It is sent only when it is one of the two names; without it the panel
   * infers the part where there is one to infer, and refuses where there are two.
   */
  async claimFreeTrafficReset(
    subscriptionId: string,
    addOnId: string,
    owner: { readonly userId?: string; readonly telegramId?: string },
    targetPart?: AddOnTargetPart,
  ): Promise<{ readonly ok: boolean; readonly reason: string | null }> {
    // The identity travels with the write. It is not decoration: the panel
    // refuses a subscription that does not belong to this caller, and the
    // first version of this call sent none — which made the route a reset
    // button for anybody else's subscription id.
    const raw = await this.transport.request<unknown>(
      'POST',
      `/api/internal/add-ons/subscriptions/${encodeURIComponent(subscriptionId)}/reset-traffic`,
      { addOnId, ...owner, ...(isAddOnTargetPart(targetPart) ? { targetPart } : {}) },
    );
    const body = (raw ?? {}) as Record<string, unknown>;
    return {
      ok: body.ok === true,
      reason: typeof body.reason === 'string' ? body.reason : null,
    };
  }

  /**
   * Creates a checkout for an extra-traffic / extra-devices top-up on an
   * existing subscription. Returns the runtime-validated provider checkout
   * payload. The client never asserts price/eligibility — those are resolved
   * upstream; the client only forwards its selection + a per-intent
   * idempotency key.
   */
  async purchase(input: AddOnPurchaseInput): Promise<AddOnCheckoutResult> {
    const payload: Record<string, unknown> = {
      addOnId: input.addOnId,
      subscriptionId: input.subscriptionId,
      gatewayType: input.gatewayType,
    };
    if (typeof input.identity.userId === 'string' && input.identity.userId.length > 0) {
      payload['userId'] = input.identity.userId;
    }
    if (typeof input.identity.telegramId === 'string' && input.identity.telegramId.length > 0) {
      payload['telegramId'] = input.identity.telegramId;
    }
    if (input.channel) payload['channel'] = input.channel;
    if (input.successUrl) payload['successUrl'] = input.successUrl;
    if (input.failUrl) payload['failUrl'] = input.failUrl;
    if (typeof input.expectedAddOnRevision === 'number') {
      payload['expectedAddOnRevision'] = input.expectedAddOnRevision;
    }
    if (typeof input.idempotencyKey === 'string' && input.idempotencyKey.length > 0) {
      payload['idempotencyKey'] = input.idempotencyKey;
    }
    if (typeof input.contractVersion === 'number') {
      payload['contractVersion'] = input.contractVersion;
    }
    if (isAddOnTargetPart(input.targetPart)) {
      payload['targetPart'] = input.targetPart;
    }
    const raw = await this.transport.request<unknown>(
      'POST',
      '/api/internal/add-ons/purchase',
      payload,
    );
    return checkoutResultSchema.parse(raw);
  }

  /**
   * Buys an add-on with the partner balance (rezeis-admin
   * `PartnerBalancePaymentService.payAddOn`): debited and delivered at once,
   * no provider, no redirect. The same selection as {@link purchase} without a
   * gateway; the key is required, so a repeat of the same press replays it.
   */
  async purchaseWithPartnerBalance(input: AddOnPartnerBalancePurchaseInput): Promise<AddOnCheckoutResult> {
    const payload: Record<string, unknown> = {
      addOnId: input.addOnId,
      subscriptionId: input.subscriptionId,
      idempotencyKey: input.idempotencyKey,
    };
    if (typeof input.identity.userId === 'string' && input.identity.userId.length > 0) {
      payload['userId'] = input.identity.userId;
    }
    if (typeof input.identity.telegramId === 'string' && input.identity.telegramId.length > 0) {
      payload['telegramId'] = input.identity.telegramId;
    }
    if (input.channel) payload['channel'] = input.channel;
    if (typeof input.expectedAddOnRevision === 'number') {
      payload['expectedAddOnRevision'] = input.expectedAddOnRevision;
    }
    if (typeof input.contractVersion === 'number') {
      payload['contractVersion'] = input.contractVersion;
    }
    if (isAddOnTargetPart(input.targetPart)) {
      payload['targetPart'] = input.targetPart;
    }
    const raw = await this.transport.request<unknown>(
      'POST',
      '/api/internal/add-ons/partner-balance/purchase',
      payload,
    );
    return checkoutResultSchema.parse(raw);
  }
}
