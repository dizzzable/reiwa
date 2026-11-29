/**
 * Content namespace — operator-managed FAQ and plan add-ons.
 */
import { apiClient } from "./transport.js";
import { getClientSource } from "@/lib/client-source";

export interface FaqItem {
  id: string;
  question: string;
  answer: string;
  mediaUrls?: string[];
  orderIndex?: number;
  locale?: string | null;
}

export const getFaq = (locale?: string) =>
  apiClient
    .get<{ items: FaqItem[] }>("/faq", {
      params: locale ? { locale } : undefined,
    })
    .then((r) => r.data.items ?? []);

/**
 * A legal document the operator switched on — plain text, already resolved to
 * the requested locale upstream.
 *
 * `body` is NEVER markup. Render it with `white-space: pre-wrap` and nothing
 * else: this type is reachable from the pre-login registration bundle, which
 * deliberately ships without a sanitizer.
 */
/**
 * Mirrors `LEGAL_DOCUMENT_KEYS` in
 * `src/infrastructure/admin-client/namespaces/legal-documents.ts`, which the
 * edge validates the registration payload against.
 *
 * Restated rather than imported: this module is in the browser bundle and
 * that one is server code. `legal-document-keys-parity.test.ts` compares the
 * two files so the copy cannot drift silently — a cabinet that omits a key
 * the panel serves ticks a box the edge then rejects.
 */
export const LEGAL_DOCUMENT_KEYS = ["USER_AGREEMENT", "PRIVACY_POLICY", "OFFER"] as const;

export type LegalDocumentKey = (typeof LEGAL_DOCUMENT_KEYS)[number];

export interface LegalDocument {
  key: LegalDocumentKey;
  title: string;
  body: string;
}

export const getLegalDocuments = (locale?: string) =>
  apiClient
    .get<{ documents: LegalDocument[] }>("/legal-documents", {
      params: locale ? { locale } : undefined,
    })
    .then((r) => r.data.documents ?? []);

export interface AddOnCheckoutResult {
  paymentId: string;
  checkoutUrl: string | null;
  amount: string;
  currency: string;
  providerMode: string;
}

/**
 * A part of a subscription issued from a plan of two parts: one subscription,
 * two Remnawave profiles, each with its own traffic.
 */
export type AddOnTargetPart = "primary" | "secondary";

export const purchaseAddOn = (input: {
  addOnId: string;
  subscriptionId: string;
  gatewayType: string;
  /** Which part of a subscription of two parts the add-on is bought for. Left
   *  out for a subscription of one part: the request is then what it always
   *  was. The cabinet's server refuses anything but the two names. */
  targetPart?: AddOnTargetPart;
  /** v2 catalog revision the user saw — the backend rejects a stale
   *  composition (`ADDON_REVISION_CONFLICT`) rather than silently selling a
   *  repriced/changed add-on. */
  expectedAddOnRevision?: number;
  /** Client-generated request idempotency key — a re-POST (double mount /
   *  retry) with the same key replays the existing draft instead of minting a
   *  second PENDING transaction. */
  idempotencyKey?: string;
}) =>
  apiClient
    .post<AddOnCheckoutResult>("/add-ons/purchase", {
      ...input,
      source: getClientSource(),
    })
    .then((r) => r.data);

// ── Subscription-scoped add-on eligibility (contract v2, T-014) ──────────────
export interface EligibleAddOn {
  id: string;
  revision: number;
  name: string;
  description: string | null;
  type: "EXTRA_TRAFFIC" | "EXTRA_DEVICES" | "RESET_TRAFFIC";
  icon: string | null;
  value: number;
  lifetime: "UNTIL_NEXT_RESET" | "UNTIL_SUBSCRIPTION_END";
  eligibility: {
    eligible: true;
    activation: "NOW" | "TERM_START";
    /** `null` for `RESET_TRAFFIC`, which grants nothing and so has no lifetime. */
    expiresAt: string | null;
    /**
     * `true` only when the panel records this purchase with an end, at
     * `expiresAt`; `false` when it is a permanent increment. Absent from a
     * panel older than the field. A date is shown only on `true`.
     */
    dated?: boolean;
    explanationCode: string;
    /**
     * Which bound `expiresAt` is: Remnawave's traffic reset, or the end of the
     * subscription, which can come first. `null` for a traffic reset. Absent
     * from a panel that predates it — the line then keeps its old wording.
     */
    endsBound?: "reset" | "subscription_end" | null;
    /**
     * Remnawave's next traffic reset (ISO) for an add-on sold until the reset —
     * the moment shown for the `reset` bound; `expiresAt` is half an hour later,
     * when the panel takes it off. Set even when the subscription's end cuts
     * the add-on short, so the bound, not this, decides what is shown.
     */
    nextResetAt?: string | null;
    /** The reset that ends this add-on is less than 24 h away: said before the payment. */
    resetSoon?: boolean;
  };
  /**
   * `RESET_TRAFFIC` only. Optional as well as nullable: the cabinet and the API
   * ship as separate images, so this build can meet a backend that predates the
   * field — and must then simply show a price rather than break.
   */
  freeAllowance?: {
    freeUsesPerTerm: number;
    freeRemaining: number;
    isFree: boolean;
  } | null;
  /**
   * `EXTRA_TRAFFIC` and `RESET_TRAFFIC` on a subscription of two parts: the
   * parts (those with a finite limit) this item can be bought for, in the
   * panel's order. Absent on a subscription of one part, from an older panel,
   * and always on `EXTRA_DEVICES`. Read it through `decideTargetPart`
   * (`features/addons/target-part.ts`), never directly.
   */
  targetParts?: AddOnTargetPart[];
  prices: { currency: string; price: string }[];
}

/** One part of a subscription of two parts, as the add-on offer names it. */
export interface AddOnSubscriptionPart {
  /** The operator's name for the part: up to 24 characters, may hold an emoji. */
  label: string;
  /** The part has a traffic limit — only such a part can be topped up or reset. */
  finite: boolean;
}

export interface AddOnEligibilityResult {
  contractVersion: 2;
  availability: "AVAILABLE" | "EMPTY";
  target: { subscriptionId: string; termId: string; planId: string } | null;
  addOns: EligibleAddOn[];
  /**
   * The operator's «Часовой пояс» (IANA) every date here is shown in, zone
   * named; `null` when none is set — UTC. Absent from an older panel.
   */
  displayTimeZone?: string | null;
  /**
   * The two parts of a subscription issued from a plan of two parts. Absent
   * for every other subscription — and when the panel's block could not be
   * read, in which case the page names the parts in its own words.
   */
  parts?: { primary: AddOnSubscriptionPart; secondary: AddOnSubscriptionPart };
}

/**
 * Authoritative per-subscription add-on eligibility (finite-baseline gating +
 * server-resolved prices), for «Дополнительные опции». An upstream outage
 * surfaces as an error (502) rather than a masked empty list.
 */
export const getSubscriptionAddOns = (subscriptionId: string) =>
  apiClient
    .get<AddOnEligibilityResult>(`/add-ons/subscriptions/${encodeURIComponent(subscriptionId)}`)
    .then((r) => r.data);

/**
 * Takes a FREE traffic reset from the subscription's allowance.
 *
 * Not a purchase: no gateway, no transaction, no checkout — which is why it has
 * its own route rather than a zero-priced trip through `purchaseAddOn`. The
 * allowance is re-counted server-side, so `ok: false` with a `reason` is the
 * normal answer for a stale tab whose free use was already spent elsewhere.
 *
 * `targetPart` names the part of a subscription of two parts whose traffic is
 * reset; without it the body is exactly what it was.
 */
export const claimFreeTrafficReset = (
  subscriptionId: string,
  addOnId: string,
  targetPart?: AddOnTargetPart,
) =>
  apiClient
    .post<{ ok: boolean; reason: string | null }>(
      `/add-ons/subscriptions/${encodeURIComponent(subscriptionId)}/reset-traffic`,
      targetPart === undefined ? { addOnId } : { addOnId, targetPart },
    )
    .then((r) => r.data);
