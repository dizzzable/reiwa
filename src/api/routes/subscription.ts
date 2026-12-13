import { Router } from "express";
import type { AdminClient } from "../../lib/admin-client.js";
import type { PurchaseType } from "../../infrastructure/admin-client/namespaces/subscription.js";
import type { SessionStore } from "../../lib/session-store.js";
import type { ReiwaConfig } from "../../config.js";
import { requireMode } from "../middleware/access-mode.js";
import { createFlexibleSessionMiddleware } from "../middleware/session.js";
import type { AuthRequest } from "../middleware/session.js";
import { resolvePurchaseChannel, resolveUserIdentity } from "../middleware/user-identity.js";
import { sendSafeError } from "../lib/error-response.js";
import { attachConnectSignatures, createConnectHandoffSigner } from "../lib/connect-handoff-signature.js";
import { invalidateStaleUserSession } from "../lib/stale-user-session.js";
import { describeUpstreamError } from "../lib/upstream-error.js";
import { narrowSubscriptionConnection, UNKNOWN_CONNECTION } from "../lib/subscription-connection.js";
import { createMergedLinkRewriter, resolveMergedLinkBase } from "../../lib/merged-subscription-link.js";

/**
 * A subscription id as the panel mints them (cuid), with room for other id
 * schemes — and nothing that could reshape the upstream path it is put into.
 * The namespace encodes it as well; a state-changing call is refused here
 * before it is encoded into anything.
 */
const SUBSCRIPTION_ID_SHAPE = /^[A-Za-z0-9_-]{1,128}$/;

/**
 * Flatten the rezeis nested quote shape
 * (`{ selectedPlan, selectedDuration, price: { price, currency, ... } }`,
 * prices as decimal strings) into the flat contract the SPA's
 * `SubscriptionQuote` type expects (`{ planName, durationDays, currency,
 * basePrice, finalPrice, discountPercent, ... }`). Without this the SPA
 * reads `quote.finalPrice` as `undefined` and crashes on `.toFixed`.
 *
 * Returns a `{ warning }`-only object when the upstream couldn't price the
 * selection (no matching gateway currency, plan not available, etc.) so the
 * SPA shows its "couldn't get price" state instead of blowing up.
 */
function flattenQuote(raw: unknown, requestedDurationDays: number): unknown {
  if (raw === null || typeof raw !== "object") {
    return { warning: "QUOTE_UNAVAILABLE" };
  }
  const q = raw as {
    selectedPlan?: { id?: string; name?: string } | null;
    selectedDuration?: { id?: string; days?: number } | null;
    price?: {
      gatewayType?: string;
      currency?: string;
      originalPrice?: string;
      price?: string;
      discountPercent?: number;
    } | null;
    warnings?: ReadonlyArray<{ code?: string; message?: string }>;
    carriedAbovePlan?: unknown;
    paidRemainderDays?: unknown;
    activeAddOns?: unknown;
  };
  if (!q.price || !q.selectedPlan) {
    // No priceable selection — surface the first warning code for the SPA.
    const warning = q.warnings?.[0]?.code ?? "QUOTE_UNAVAILABLE";
    return { warning, warnings: q.warnings ?? [] };
  }
  const finalPrice = Number.parseFloat(q.price.price ?? "0");
  const basePrice = Number.parseFloat(
    q.price.originalPrice ?? q.price.price ?? "0",
  );
  const carriedAbovePlan = readCarriedAbovePlan(q.carriedAbovePlan);
  const paidRemainderDays = readPaidRemainderDays(q.paidRemainderDays);
  const activeAddOns = readActiveAddOns(q.activeAddOns);
  return {
    planId: q.selectedPlan.id ?? null,
    planName: q.selectedPlan.name ?? "",
    durationDays: q.selectedDuration?.days ?? requestedDurationDays,
    currency: q.price.currency ?? "",
    basePrice,
    finalPrice,
    discountPercent: q.price.discountPercent ?? 0,
    gatewayType: q.price.gatewayType ?? "",
    ...(carriedAbovePlan === null ? {} : { carriedAbovePlan }),
    ...(paidRemainderDays === null ? {} : { paidRemainderDays }),
    ...(activeAddOns === null ? {} : { activeAddOns }),
  };
}

/** A live add-on an UPGRADE keeps, as the SPA receives it. */
interface ActiveAddOnKept {
  type: "EXTRA_TRAFFIC" | "EXTRA_DEVICES";
  value: number;
  expiresAt: string | null;
  /** `'secondary'` when the panel says the traffic was bought for the second part of a two-part subscription. */
  part?: "primary" | "secondary";
}

/** Far more than any subscription holds; a longer list is not a real answer. */
const MAX_ACTIVE_ADD_ONS = 50;

/** What `Date.prototype.toISOString` writes, which is how the panel sends an instant. */
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;

/**
 * UPGRADE only: the live add-ons the subscription keeps across the upgrade,
 * each with the end the panel says it will have — its own date, never later
 * than the new end; `null` is "until the subscription ends", for a new term
 * with no end. Never part of `carriedAbovePlan`, so the review names each
 * one once.
 *
 * Re-stated entry by entry: a known type, a whole positive value, and an ISO
 * instant or `null`. `part` is optional and is passed on only as the panel's
 * own `'primary'`/`'secondary'` — the part of a two-part subscription the
 * traffic was bought for, which the SPA must not judge against the first
 * part's limit. ALL OR NOTHING: one malformed entry drops the whole list,
 * because a list with a line missing would tell the customer that add-on ends
 * with the upgrade — something untrue, where no list says nothing. `null`, and
 * no line, also when the panel sends none (one older than the field: the
 * cabinet ships first) or an empty list.
 */
function readActiveAddOns(raw: unknown): ActiveAddOnKept[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_ACTIVE_ADD_ONS) return null;
  const kept: ActiveAddOnKept[] = [];
  for (const entry of raw as unknown[]) {
    if (entry === null || typeof entry !== "object") return null;
    const { type, value, expiresAt, part } = entry as Record<string, unknown>;
    if (type !== "EXTRA_TRAFFIC" && type !== "EXTRA_DEVICES") return null;
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) return null;
    if (
      expiresAt !== null &&
      (typeof expiresAt !== "string" || !ISO_INSTANT.test(expiresAt) || Number.isNaN(Date.parse(expiresAt)))
    ) {
      return null;
    }
    if (part !== undefined && part !== "primary" && part !== "secondary") return null;
    kept.push({ type, value, expiresAt, ...(part === undefined ? {} : { part }) });
  }
  return kept;
}

/**
 * UPGRADE only: the whole days the old plan's paid remainder would add to the
 * new term, as the panel estimated it for this quote (it counts again at
 * payment). Passed on only as a whole, non-negative, safe integer — dropped,
 * and the review says what it always said, when the panel sends none (one
 * older than the field: the cabinet ships first) or anything else.
 */
function readPaidRemainderDays(raw: unknown): number | null {
  return typeof raw === "number" && Number.isSafeInteger(raw) && raw >= 0 ? raw : null;
}

/**
 * What an UPGRADE keeps above the new plan (paid add-ons, an operator's raise,
 * a bonus), re-stated field by field from the panel's `carriedAbovePlan`.
 *
 * `null` — and the SPA shows no line — when the panel sends none (one older
 * than the field: the cabinet ships first), when nothing carries, or when the
 * field is anything but whole non-negative counts and two booleans. A
 * malformed field then says nothing rather than something untrue.
 */
function readCarriedAbovePlan(raw: unknown): {
  deviceLimit: number;
  trafficLimitGb: number;
  unlimitedDevices: boolean;
  unlimitedTraffic: boolean;
  secondTrafficLimitGb?: number;
  secondUnlimitedTraffic?: boolean;
} | null {
  if (raw === null || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const count = (entry: unknown): number | null =>
    typeof entry === "number" && Number.isSafeInteger(entry) && entry >= 0 ? entry : null;
  const deviceLimit = count(value.deviceLimit);
  const trafficLimitGb = count(value.trafficLimitGb);
  const { unlimitedDevices, unlimitedTraffic } = value;
  if (
    deviceLimit === null ||
    trafficLimitGb === null ||
    typeof unlimitedDevices !== "boolean" ||
    typeof unlimitedTraffic !== "boolean"
  ) {
    return null;
  }
  // THE SECOND PART'S OWN TWO FIELDS (owner, 04.12.2026) are OPTIONAL: absent
  // from a panel older than them, and absent when nothing carries onto the
  // second part. Each is passed on only in its own shape — a malformed one says
  // nothing there and leaves the rest of the carry intact.
  const secondTrafficLimitGb = value.secondTrafficLimitGb === undefined ? undefined : count(value.secondTrafficLimitGb);
  const secondUnlimitedTraffic =
    typeof value.secondUnlimitedTraffic === "boolean" ? value.secondUnlimitedTraffic : undefined;
  const second =
    secondTrafficLimitGb === undefined || secondTrafficLimitGb === null
      ? {}
      : { secondTrafficLimitGb };
  if (deviceLimit === 0 && trafficLimitGb === 0 && !unlimitedDevices && !unlimitedTraffic && Object.keys(second).length === 0 && secondUnlimitedTraffic !== true) {
    return null;
  }
  return {
    deviceLimit,
    trafficLimitGb,
    unlimitedDevices,
    unlimitedTraffic,
    ...second,
    ...(secondUnlimitedTraffic === true ? { secondUnlimitedTraffic: true } : {}),
  };
}

/**
 * Flatten the rezeis action-policy shape (`{ actions: { NEW, ADDITIONAL,
 * RENEW, UPGRADE, TRIAL }, ... }`) into the flat `{ canBuy, canRenew,
 * canUpgrade, canTrial }` contract the SPA's `ActionPolicy` type expects.
 * Without this the SPA reads every `can*` flag as `undefined`, so the
 * subscription page never renders its Renew / Buy / Upgrade buttons.
 *
 * Also surfaces the multi-subscription capacity snapshot so the SPA can
 * toast "limit reached" on Buy (effective max = max(user.maxSubscriptions,
 * global defaultMaxSubscriptions when multi-sub is enabled)).
 */
function flattenActionPolicy(raw: unknown): {
  canBuy: boolean;
  canRenew: boolean;
  canUpgrade: boolean;
  canTrial: boolean;
  activeSubscriptionCount: number;
  maxSubscriptions: number;
  limitReached: boolean;
  lifetime: boolean;
} {
  const obj =
    raw !== null && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const actions =
    obj.actions !== null && typeof obj.actions === "object"
      ? ((obj.actions as Record<string, unknown>) ?? {})
      : {};
  const flag = (key: string): boolean => actions[key] === true;
  const canBuy = flag("NEW") || flag("ADDITIONAL");
  const activeSubscriptionCount =
    typeof obj.activeSubscriptionCount === "number" &&
    Number.isFinite(obj.activeSubscriptionCount)
      ? Math.max(0, Math.floor(obj.activeSubscriptionCount))
      : 0;
  const maxSubscriptions =
    typeof obj.maxSubscriptions === "number" && Number.isFinite(obj.maxSubscriptions)
      ? Math.max(1, Math.floor(obj.maxSubscriptions))
      : 1;
  const warnings = Array.isArray(obj.warnings) ? obj.warnings : [];
  const warned = (code: string): boolean =>
    warnings.some(
      (w) => w !== null && typeof w === "object" && (w as { code?: string }).code === code,
    );
  const warnedLimit = warned("SUBSCRIPTION_LIMIT_REACHED");
  // Capacity exhausted: effective max already folds per-user maxSubscriptions
  // and global multi-sub defaultMaxSubscriptions on the admin side.
  const limitReached =
    warnedLimit || activeSubscriptionCount >= maxSubscriptions;
  return {
    // A "buy" is any purchase that creates a new subscription.
    canBuy,
    canRenew: flag("RENEW"),
    canUpgrade: flag("UPGRADE"),
    canTrial: flag("TRIAL"),
    activeSubscriptionCount,
    maxSubscriptions,
    limitReached,
    // The subscription has no end date, so RENEW is closed and the page says
    // why rather than showing a dead button. Read from the panel's warning:
    // the subscription list overlays the VPN panel's date, so the row the SPA
    // holds usually has one. A panel older than the rule sends no such warning.
    lifetime: warned("SUBSCRIPTION_IS_LIFETIME"),
  };
}

/**
 * Re-states the server list at this hop instead of forwarding the panel's body.
 *
 * The panel already constrains it — the response is built field by field and a
 * spec pins the exact key set. But the two are SEPARATE IMAGES on separate
 * release trains, so "the panel is careful" is a claim about a version, not
 * about the process running upstream right now. A panel that ever widens the
 * shape would reach a customer's browser through here with nothing in between.
 *
 * Unknown fields are dropped rather than refused: this screen must never be the
 * reason a working subscription shows an error, and a newer panel sending an
 * extra field is not a failure.
 */
function narrowServerList(payload: unknown): {
  servers: Record<string, unknown>[];
  recommendedServerId: string | null;
} {
  const source = isRecord(payload) ? payload : {};
  const rows = Array.isArray(source["servers"]) ? source["servers"] : [];
  const recommended = source["recommendedServerId"];
  return {
    servers: rows.filter(isRecord).map((row) => ({
      id: asString(row["id"]),
      // `separator` for a section header the operator tagged in Remnawave,
      // `server` for everything else. Only that exact literal is forwarded:
      // missing, junk, a different case, or a kind some future panel invents
      // all become `server`, because the one thing an unrecognised value must
      // never do is hide a row or restyle it — a server drawn as a heading loses
      // its status in front of the customer using it.
      //
      // Either upgrade order degrades to the screen as it was. A cabinet older
      // than this line drops `kind` like any unknown field, so a newer panel's
      // header reaches it as the grey "no data" row that host always was (the
      // panel sends a header with every server field empty). A panel older than
      // the field sends no `kind` at all, so every row here is a server.
      kind: row["kind"] === "separator" ? "separator" : "server",
      name: asString(row["name"]),
      // The host's badge text — `serverDescription`, which VPN clients draw as
      // a chip under the name. Operator free text written for customers, so it
      // is safe to pass; `null` from a panel that predates the field, which the
      // row simply renders without a badge.
      description: asNullableString(row["description"]),
      flag: asNullableString(row["flag"]),
      countryCode: asNullableString(row["countryCode"]),
      status: asString(row["status"]),
      uptimeSeconds: typeof row["uptimeSeconds"] === "number" ? row["uptimeSeconds"] : null,
      // `usersOnline` is deliberately NOT forwarded. The panel derives the
      // recommendation from it, and that is its only use — the browser never
      // rendered it anywhere. A live per-server count of the people connected
      // right now is load data the operator never chose to publish, and a
      // field nothing reads is exactly the kind that leaks without anyone
      // noticing. Dropping it here, rather than in the panel, keeps the fix
      // inside this image: a panel that still sends it changes nothing.
    })),
    recommendedServerId: typeof recommended === "string" ? recommended : null,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asNullableString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

export function createSubscriptionRouter(deps: {
  adminClient: AdminClient | null;
  sessionStore: SessionStore | null;
  config: ReiwaConfig;
}) {
  const { adminClient, sessionStore } = deps;
  const requireSession = createFlexibleSessionMiddleware(sessionStore);
  const connectHandoff = createConnectHandoffSigner(deps.config.REZEIS_INTERNAL_SHARED_SECRET);
  const router = Router();

  // A subscription of two parts goes out with ONE link — the cabinet's merged
  // one — in place of its first profile's (`lib/merged-subscription-link.ts`).
  // Both routes below hand subscriptions to the SPA, and they are the only two
  // that do; each is rewritten before anything else touches the answer.
  //
  // Without a public address there is nothing to build that link on, and the
  // subscription keeps the first profile's. Said once per process, because the
  // symptom is a customer of a two-part plan seeing half their servers with not
  // a line anywhere — and never with the token or the link in that line.
  const mergedLinks = createMergedLinkRewriter(resolveMergedLinkBase(deps.config));
  let noMergedLinkBaseReported = false;
  const reportNoMergedLinkBase = (req: AuthRequest) => (): void => {
    if (noMergedLinkBaseReported) return;
    noMergedLinkBaseReported = true;
    req.log?.warn(
      "REIWA_DOMAIN is not set: a subscription of two parts is handed out with its first part's link only",
    );
  };

  // GET /api/v1/subscription
  router.get("/subscription", requireSession, async (req: AuthRequest, res) => {
    try {
      const sub = await adminClient?.subscription.getActive(resolveUserIdentity(req));
      res.json(mergedLinks.one(sub, reportNoMergedLinkBase(req)) ?? null);
    } catch {
      res.json(null);
    }
  });

  // POST /api/v1/subscription/action-policy
  router.post(
    "/subscription/action-policy",
    requireSession,
    async (req: AuthRequest, res) => {
      try {
        const { subscriptionId } = (req.body ?? {}) as Record<string, unknown>;
        const policy = await adminClient?.subscription.getActionPolicy(
          resolveUserIdentity(req),
          subscriptionId !== undefined ? String(subscriptionId) : undefined,
        );
        res.json(flattenActionPolicy(policy));
      } catch (e: unknown) {
        sendSafeError(req, res, e, 500, "Failed to load action policy", "subscription/action-policy");
      }
    },
  );

  // GET /api/v1/subscription/:subscriptionId/servers — the servers behind one
  // subscription, for the globe a customer opens by double-tapping the card.
  //
  // Empty on any failure, deliberately. The panel already answers with an empty
  // list when it cannot reach Remnawave; this catch covers the panel itself
  // being unreachable. Either way the card underneath is working, and an error
  // here would be the only broken thing on the screen.
  router.get(
    "/subscription/:subscriptionId/servers",
    requireSession,
    async (req: AuthRequest, res) => {
      const empty = { servers: [], recommendedServerId: null };
      try {
        const result = await adminClient?.subscription.listServers(
          resolveUserIdentity(req),
          String(req.params["subscriptionId"]),
        );
        res.json(narrowServerList(result));
      } catch (error) {
        // The only catch in this router that used to say nothing at all. Every
        // other handler reports through `sendSafeError`, which cannot be used
        // here because it sets a non-200 and this route answers empty by
        // design — but a panel outage still has to leave a trace, or the
        // symptom is a globe with no servers and not one line anywhere.
        req.log?.warn(
          { err: error },
          "GET /subscription/:id/servers failed; answering an empty list",
        );
        res.json(empty);
      }
    },
  );

  // POST /api/v1/subscription/:subscriptionId/connect-help/dismiss — × on the
  // dashboard's «Не получилось подключиться?».
  //
  // The customer is the SESSION's, never anything in the request: there is no
  // body to read, and the panel refuses a subscription that is not the resolved
  // user's. The id comes from the path and must look like one.
  //
  // `{ dismissed: false }` with a 200 when there is nothing to record: no panel
  // connection, or a 404 — a panel older than the banner has no such route, and
  // a subscription that is not this customer's is not one to confirm or deny.
  // The SPA has already hidden the banner and does not wait for this answer, so
  // the only thing a failure can usefully leave is a line in the log.
  router.post(
    "/subscription/:subscriptionId/connect-help/dismiss",
    requireSession,
    async (req: AuthRequest, res) => {
      const subscriptionId = String(req.params["subscriptionId"] ?? "");
      if (!SUBSCRIPTION_ID_SHAPE.test(subscriptionId)) {
        res.status(400).json({ message: "subscriptionId is invalid" });
        return;
      }
      if (!adminClient) {
        res.json({ dismissed: false });
        return;
      }
      try {
        await adminClient.subscription.dismissConnectHelp(resolveUserIdentity(req), subscriptionId);
        res.json({ dismissed: true });
      } catch (error: unknown) {
        // First, because a deleted or blocked account also answers 404/403,
        // and its cookie must not outlive the answer.
        if (await invalidateStaleUserSession(req, error)) {
          res.status(401).json({ message: "Session expired" });
          return;
        }
        if (describeUpstreamError(error).status === 404) {
          res.json({ dismissed: false });
          return;
        }
        sendSafeError(req, res, error, 502, "Failed to hide the tip", "subscription/connect-help/dismiss");
      }
    },
  );

  // GET /api/v1/subscription/:subscriptionId/connection — the guided connect
  // walk asking, every few seconds, whether the VPN came online.
  //
  // Always a 200 with `{ state }`, and `unknown` for everything that is not an
  // answer about the profile: no panel connection, a panel older than the walk
  // (404), an outage. The walk shows a manual «Всё работает» on `unknown`, so
  // turning a failure into an error status would only make the SPA retry a
  // question nobody can answer. Narrowed field by field — the panel's body
  // never reaches the browser as it came.
  router.get(
    "/subscription/:subscriptionId/connection",
    requireSession,
    async (req: AuthRequest, res) => {
      const subscriptionId = String(req.params["subscriptionId"] ?? "");
      if (!SUBSCRIPTION_ID_SHAPE.test(subscriptionId)) {
        res.status(400).json({ message: "subscriptionId is invalid" });
        return;
      }
      res.setHeader("Cache-Control", "no-store");
      if (!adminClient) {
        res.json(UNKNOWN_CONNECTION);
        return;
      }
      try {
        const answer = await adminClient.subscription.getConnection(resolveUserIdentity(req), subscriptionId);
        res.json(narrowSubscriptionConnection(answer));
      } catch (error: unknown) {
        if (await invalidateStaleUserSession(req, error)) {
          res.status(401).json({ message: "Session expired" });
          return;
        }
        if (describeUpstreamError(error).status !== 404) {
          req.log?.warn({ err: error }, "GET /subscription/:id/connection failed; answering unknown");
        }
        res.json(UNKNOWN_CONNECTION);
      }
    },
  );

  // GET /api/v1/subscriptions/all — all user subscriptions (historical)
  router.get(
    "/subscriptions/all",
    requireSession,
    async (req: AuthRequest, res) => {
      res.setHeader("Cache-Control", "no-store");
      if (!adminClient) {
        res.status(503).json({ message: "Subscription service unavailable" });
        return;
      }
      try {
        const result = await adminClient.subscription.getAll(resolveUserIdentity(req));
        // Only the panel can confirm an empty list. A fallback [] would also
        // overwrite the last successful cards on a background refresh.
        if (!isRecord(result) || !Array.isArray(result["subscriptions"]) ||
            !result["subscriptions"].every(isRecord)) {
          res.status(502).json({ message: "Invalid subscription list" });
          return;
        }
        // Each url signed for the public `/connect/open` page, which asks the
        // cabinet whether it issued the subscription inside its link. Signed
        // AFTER the merged link took the first profile's place: the signature
        // has to be over the link the connect screen will actually hand on.
        res.json(
          attachConnectSignatures(
            mergedLinks.list(result, reportNoMergedLinkBase(req)),
            connectHandoff,
          ),
        );
      } catch (error: unknown) {
        if (await invalidateStaleUserSession(req, error)) {
          res.status(401).json({ message: "Session expired" });
          return;
        }
        sendSafeError(req, res, error, 502, "Failed to load subscriptions", "subscriptions/all");
      }
    },
  );

  // POST /api/v1/subscription/trial — activate trial
  router.post(
    "/subscription/trial",
    requireSession,
    async (req: AuthRequest, res) => {
      try {
        if (!adminClient) {
          res.status(503).json({ message: "Service unavailable. Please retry after 30 seconds." });
          return;
        }
        const result = await adminClient.trial.activate(resolveUserIdentity(req));
        res.json(result ?? { ok: true });
      } catch (e: unknown) {
        sendSafeError(req, res, e, 400, "Trial activation failed", "subscription/trial");
      }
    },
  );

  // POST /api/v1/subscription/quote
  router.post(
    "/subscription/quote",
    requireSession,
    async (req: AuthRequest, res) => {
      try {
        const { planId, durationDays, gatewayType, purchaseType, subscriptionId } =
          (req.body ?? {}) as Record<string, unknown>;
        if (!planId || !durationDays || !gatewayType) {
          res.status(400).json({
            message: "planId, durationDays and gatewayType are required",
          });
          return;
        }
        const quote = await adminClient?.subscription.getQuote(
          resolveUserIdentity(req),
          (typeof purchaseType === "string" ? purchaseType : "NEW") as PurchaseType,
          String(planId),
          Number(durationDays),
          String(gatewayType),
          subscriptionId !== undefined ? String(subscriptionId) : undefined,
        );
        res.json(flattenQuote(quote, Number(durationDays)));
      } catch (e: unknown) {
        sendSafeError(req, res, e, 500, "Failed to price the selection", "subscription/quote");
      }
    },
  );

  // POST /api/v1/subscription/renewal-options
  //
  // Lists the user's renewable subscriptions with per-item renewal
  // pricing so the SPA wizard can render the selection step (skipped
  // when there is exactly one renewable subscription). Forwards the
  // session-resolved identity, so it works for both web and Mini App.
  router.post(
    "/subscription/renewal-options",
    requireSession,
    async (req: AuthRequest, res) => {
      try {
        const { subscriptionIds, gatewayType, durations, plans } = (req.body ?? {}) as Record<string, unknown>;
        const context = req.context ?? "web";
        const channel = resolvePurchaseChannel(context);
        const subscriptionIdsValid =
          Array.isArray(subscriptionIds) &&
          subscriptionIds.every((id) => typeof id === "string" && id.length > 0);
        const durationsValid =
          Array.isArray(durations) &&
          durations.every(
            (d) =>
              d !== null &&
              typeof d === "object" &&
              typeof (d as { subscriptionId?: unknown }).subscriptionId === "string" &&
              Number.isFinite((d as { days?: unknown }).days),
          );
        const plansValid =
          Array.isArray(plans) &&
          plans.every(
            (p) =>
              p !== null &&
              typeof p === "object" &&
              typeof (p as { subscriptionId?: unknown }).subscriptionId === "string" &&
              typeof (p as { planId?: unknown }).planId === "string",
          );
        const result = await adminClient?.subscription.getRenewalOptions(
          resolveUserIdentity(req),
          {
            ...(subscriptionIdsValid
              ? { subscriptionIds: subscriptionIds as readonly string[] }
              : {}),
            ...(typeof gatewayType === "string" && gatewayType.length > 0
              ? { gatewayType }
              : {}),
            ...(durationsValid
              ? {
                  durations: (durations as ReadonlyArray<{ subscriptionId: string; days: number }>).map(
                    (d) => ({ subscriptionId: String(d.subscriptionId), days: Number(d.days) }),
                  ),
                }
              : {}),
            ...(plansValid
              ? {
                  plans: (plans as ReadonlyArray<{ subscriptionId: string; planId: string }>).map(
                    (p) => ({ subscriptionId: String(p.subscriptionId), planId: String(p.planId) }),
                  ),
                }
              : {}),
            channel,
          },
        );
        res.json(result ?? { items: [], currency: null, total: null });
      } catch (e: unknown) {
        sendSafeError(req, res, e, 500, "Failed to load renewal options", "subscription/renewal-options");
      }
    },
  );

  // POST /api/v1/subscription/upgrade-options
  //
  // Returns the upgrade target plans for a subscription (the plans its
  // current plan can transition to), each carrying its available durations
  // so the SPA upgrade wizard can let the user pick a target + term. Price
  // for a chosen target is fetched via the existing /subscription/quote.
  router.post(
    "/subscription/upgrade-options",
    requireSession,
    async (req: AuthRequest, res) => {
      try {
        const { subscriptionId, gatewayType } = (req.body ?? {}) as Record<string, unknown>;
        if (typeof subscriptionId !== "string" || subscriptionId.length === 0) {
          res.status(400).json({ message: "subscriptionId is required" });
          return;
        }
        const quote = (await adminClient?.subscription.getUpgradeOptions(
          resolveUserIdentity(req),
          subscriptionId,
          typeof gatewayType === "string" && gatewayType.length > 0 ? gatewayType : undefined,
        )) as
          | {
              availablePlans?: unknown;
              warnings?: unknown;
              selectedSubscriptionId?: unknown;
            }
          | null
          | undefined;
        res.json({
          subscriptionId,
          plans: Array.isArray(quote?.availablePlans) ? quote!.availablePlans : [],
          warnings: Array.isArray(quote?.warnings) ? quote!.warnings : [],
        });
      } catch (e: unknown) {
        sendSafeError(req, res, e, 500, "Failed to load upgrade options", "subscription/upgrade-options");
      }
    },
  );

  // DELETE /api/v1/subscription/:id
  //
  // Self-service deletion of one of the user's own subscriptions. Forwards the
  // session-resolved identity to rezeis-admin, which enforces ownership,
  // revokes the Remnawave profile and soft-deletes the row. Final, no refund.
  router.delete(
    "/subscription/:id",
    requireSession,
    requireMode('subscription.mutate'),
    async (req: AuthRequest, res) => {
      try {
        const subscriptionId = req.params.id;
        if (typeof subscriptionId !== "string" || subscriptionId.length === 0) {
          res.status(400).json({ message: "subscriptionId is required" });
          return;
        }
        const result = await adminClient?.subscription.deleteSubscription(
          resolveUserIdentity(req),
          subscriptionId,
        );
        res.json(result ?? { deleted: true });
      } catch (e: unknown) {
        sendSafeError(req, res, e, 500, "Failed to delete subscription", "subscription/delete");
      }
    },
  );

  return router;
}
