/**
 * merged-subscription-link
 * ────────────────────────
 * The ONE link a subscription of two parts has: `<cabinet>/sub/m/<token>`.
 *
 * A plan may have a second part with its own Remnawave squads and its own
 * traffic. Its subscription is one row in the panel and TWO Remnawave profiles,
 * and the panel keeps sending the first profile's own link as `url` and
 * `configUrl` — with `mergedLinkToken` beside them once the second profile is
 * linked. A customer who added that `url` to an app would get the first part's
 * servers and never see the second. The link that holds both is served by this
 * cabinet (`api/routes/merged-subscription.ts`), so this is where it is put
 * together.
 *
 * ── One choke point ─────────────────────────────────────────────────────────
 *
 * The panel's answer is rewritten before anything else reads it — before the
 * connect handoff signature too (`api/lib/connect-handoff-signature.ts`), which
 * therefore covers the merged link. Every reader of `url` then hands over the
 * merged link without knowing the subscription has two parts: «Подключить», the
 * connect screen and the walk, an app's deep link, the QR code, «copy», «add a
 * device», the public `/connect/open` page.
 *
 * ── The address is the operator's, never the request's ──────────────────────
 *
 * The link is pasted into a VPN app and asked for months. It is built on the
 * configured public address alone (`REIWA_DOMAIN`), like the payment return
 * address and the password reset link, and never on the Host a request arrived
 * with: behind a proxy that does not forward the public Host that would mint a
 * link no app can reach, and the bot, which has no request at all, would hand
 * out a different one. With no public address the subscription keeps the first
 * profile's link — half its servers, where a link to nowhere is none of them.
 *
 * ── What stays on the row ───────────────────────────────────────────────────
 *
 * `mergedLinkToken` stays on a row whose link was rewritten and is removed from
 * every other. To the SPA its presence means exactly one thing: this `url` is
 * the cabinet's own merged link, and there is no external subscription page
 * behind it — a browser that opens it is sent back to the cabinet. The token is
 * already inside that `url`, so nothing more is handed over by keeping it.
 *
 * Everything else on the row is the panel's and untouched. Devices, servers and
 * the connection probe are addressed by the subscription's id, never by
 * anything read out of its link.
 *
 * Nothing here logs a token or a link, and nothing that calls it may.
 */
import { resolveReiwaPublicUrl, type ReiwaConfig } from "../config.js";

/** Where the cabinet serves it: `app.get("/sub/m/:token")`. */
const MERGED_SUBSCRIPTION_PATH = "/sub/m/";

/**
 * A token as the panel mints one (24 random bytes in base64url) and as the
 * route accepts one. Anything else never becomes part of an address.
 */
const MERGED_LINK_TOKEN = /^[A-Za-z0-9_-]{16,64}$/;

export function isMergedLinkToken(value: unknown): value is string {
  return typeof value === "string" && MERGED_LINK_TOKEN.test(value);
}

/**
 * The address merged links are built on: the cabinet's configured public URL,
 * or `null` when there is none — or it is not an http(s) address at all.
 */
export function resolveMergedLinkBase(config: ReiwaConfig): string | null {
  const base = resolveReiwaPublicUrl(config);
  if (base === null) return null;
  try {
    const url = new URL(base);
    const plain = url.username === "" && url.password === "" && url.search === "" && url.hash === "";
    return plain && (url.protocol === "https:" || url.protocol === "http:") ? base : null;
  } catch {
    return null;
  }
}

/** `<base>/sub/m/<token>`, or `null` without a base or for anything that is not a token. */
export function buildMergedSubscriptionUrl(base: string | null, token: unknown): string | null {
  if (base === null || !isMergedLinkToken(token)) return null;
  return `${base.replace(/\/+$/, "")}${MERGED_SUBSCRIPTION_PATH}${token}`;
}

export interface MergedLinkRewriter {
  /** One subscription as the panel sent it (`GET /subscription`). */
  one(row: unknown, onNoBase?: () => void): unknown;
  /** `{ subscriptions: [...] }` (`GET /subscriptions/all`). */
  list(payload: unknown, onNoBase?: () => void): unknown;
}

/**
 * The rewrite for one cabinet.
 *
 * A row with a well-formed `mergedLinkToken` and a link of its own gets the
 * merged link as `url` (and as `configUrl`, where the row has that alias) and
 * keeps the token. Every other row that carries the key loses it and keeps its
 * `url`: a malformed token, a subscription with no link yet — which is how the
 * SPA knows it is still being set up, and stays that way — and any row at all
 * when there is no `base`. A row without the key, and any shape this does not
 * recognise, passes through as it came: this must never be the reason a working
 * subscription list turns into an error.
 *
 * `onNoBase` is told when a subscription that has a merged link goes out with
 * the first profile's instead, so the caller can say so in its log.
 */
export function createMergedLinkRewriter(base: string | null): MergedLinkRewriter {
  const one = (row: unknown, onNoBase?: () => void): unknown => {
    if (!isRecord(row) || !("mergedLinkToken" in row)) return row;
    const { mergedLinkToken: token, ...rest } = row;
    const own = rest["url"];
    if (!isMergedLinkToken(token) || typeof own !== "string" || own.length === 0) return rest;
    const link = buildMergedSubscriptionUrl(base, token);
    if (link === null) {
      onNoBase?.();
      return rest;
    }
    return {
      ...rest,
      url: link,
      ...("configUrl" in rest ? { configUrl: link } : {}),
      mergedLinkToken: token,
    };
  };

  return {
    one,
    list(payload, onNoBase) {
      if (!isRecord(payload) || !Array.isArray(payload["subscriptions"])) return payload;
      return {
        ...payload,
        subscriptions: payload["subscriptions"].map((row: unknown) => one(row, onNoBase)),
      };
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
