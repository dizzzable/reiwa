/**
 * The two parts of a subscription, as every screen that shows traffic reads them.
 *
 * A plan may have a second part: its own servers (Remnawave squads) and its own
 * traffic allowance — a number of gigabytes, or none at all. The customer holds
 * ONE subscription and ONE link; what differs is that its traffic is two
 * counters, and one of them running out switches off that part's servers while
 * the other part keeps working. A single «Трафик» line cannot say that, so a
 * subscription with `parts` is drawn as two rows — the part's caption, what is
 * left, a thin bar — and one without them exactly as it always was.
 *
 * Pure, and in one place, for the reason `subscriptionTitle` is: the home card,
 * the picker tile, the connect screen and the subscription page all answer the
 * same three questions per part (is it capped, how full is it, is it spent),
 * and a threshold written into four components is four thresholds.
 *
 * ── What the panel sends ────────────────────────────────────────────────────
 *
 * `parts` on each subscription of `GET /subscriptions/all` and
 * `GET /subscription`, relayed by the BFF as it came: exactly two entries, the
 * primary first, or no field at all for an ordinary subscription. It is read
 * field by field here. Anything that is not two well-formed parts — a panel
 * older than the feature, one entry, a key twice, a limit that is not a number
 * — reads as "no parts", and the screen draws the single line it always drew:
 * half a pair of rows would be a statement about traffic nobody made.
 */
import type { SubscriptionPart } from "@/types/api";

/** From this share of its allowance a part's bar turns to the warning colour. */
export const PART_WARNING_FROM = 0.8;

/** The operator's caption is at most this long; a longer one is cut, not trusted. */
const MAX_LABEL_LENGTH = 24;

export type SubscriptionPartKey = "primary" | "secondary";

/**
 * How a part's row is coloured.
 *
 *   calm    — plenty left, or no cap at all;
 *   warning — a capped part at 80% or more;
 *   spent   — at 100%, or the panel says the part is limited: its servers are
 *             off. The panel's word wins over the arithmetic in both
 *             directions it can — usage arrives rounded and a little late.
 */
export type SubscriptionPartTone = "calm" | "warning" | "spent";

export interface SubscriptionPartView {
  readonly key: SubscriptionPartKey;
  /** The operator's caption, trimmed; EMPTY when there is none — the row then names the part itself. */
  readonly label: string;
  /** GB, or `null` for a part with no cap. */
  readonly limit: number | null;
  /** GB, or `null` when usage is not known — which is not zero. */
  readonly used: number | null;
  /**
   * How full the part's bar is, 0…1 — always 1 for a spent part. `null` for a
   * working part with no cap: it has no bar to fill, and gets a dashed line.
   */
  readonly progress: number | null;
  readonly tone: SubscriptionPartTone;
}

export type SubscriptionPartsView = readonly [SubscriptionPartView, SubscriptionPartView];

/** The subscription's two parts, the primary first — or `null` for an ordinary subscription. */
export function readSubscriptionParts(
  subscription: { readonly parts?: unknown } | null | undefined,
): SubscriptionPartsView | null {
  const raw = subscription?.parts;
  if (!Array.isArray(raw) || raw.length !== 2) return null;
  const first = readPart(raw[0]);
  const second = readPart(raw[1]);
  if (first === null || second === null || first.key === second.key) return null;
  return first.key === "primary" ? [first, second] : [second, first];
}

function readPart(raw: unknown): SubscriptionPartView | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const part = raw as Readonly<Partial<Record<keyof SubscriptionPart, unknown>>>;
  if (part.key !== "primary" && part.key !== "secondary") return null;

  // `null` is the panel's "unlimited". Zero and below are read the same way, as
  // every other traffic line in the cabinet reads them; anything else that is
  // not a number is not an answer.
  let limit: number | null;
  if (part.trafficLimit === null) limit = null;
  else if (typeof part.trafficLimit === "number" && Number.isFinite(part.trafficLimit)) {
    limit = part.trafficLimit > 0 ? part.trafficLimit : null;
  } else return null;

  const used =
    typeof part.trafficUsed === "number" && Number.isFinite(part.trafficUsed) && part.trafficUsed >= 0
      ? part.trafficUsed
      : null;
  const limited = part.limited === true;
  const share = limit === null || used === null ? null : Math.min(used / limit, 1);
  const tone: SubscriptionPartTone =
    limited || share === 1 ? "spent" : share !== null && share >= PART_WARNING_FROM ? "warning" : "calm";

  return {
    key: part.key,
    label: typeof part.label === "string" ? Array.from(part.label.trim()).slice(0, MAX_LABEL_LENGTH).join("") : "",
    limit,
    used,
    // A spent part's bar is full even when usage is unknown or a rounding short
    // of the cap: the bar says what the words beside it say.
    progress: tone === "spent" ? 1 : limit === null ? null : (share ?? 0),
    tone,
  };
}

/**
 * The dictionary key that names a part the operator gave no caption: «Часть 1»,
 * «Часть 2». Two parts with nothing to tell them apart would be two bars and no
 * way to know which servers each one is.
 */
export function partFallbackLabelKey(
  key: SubscriptionPartKey,
): "subscriptionParts.primary" | "subscriptionParts.secondary" {
  return key === "primary" ? "subscriptionParts.primary" : "subscriptionParts.secondary";
}

/**
 * Gigabytes as a customer reads them: «35,2», «0,04», «100».
 *
 * Two decimals under ten, where a tenth of a gigabyte is most of what a light
 * user has spent, and one from there on. In the interface language's own
 * notation (`getActiveLocale()`) — the comma in Russian is not decoration.
 */
export function formatGigabytes(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, {
    maximumFractionDigits: value < 10 ? 2 : 1,
    useGrouping: false,
  }).format(value);
}
