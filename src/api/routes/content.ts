import { Router } from "express";
import type { AdminClient } from "../../lib/admin-client.js";
import type { SessionStore } from "../../lib/session-store.js";
import type { ReiwaConfig } from "../../config.js";
import { createFlexibleSessionMiddleware, type AuthRequest } from "../middleware/session.js";
import { requireMode } from "../middleware/access-mode.js";
import { resolveUserIdentity } from "../middleware/user-identity.js";
import { buildPaymentReturnUrl, resolvePurchaseContext } from "../../lib/payment-return-url.js";
import { sendSafeError } from "../lib/error-response.js";
import { describeUpstreamError } from "../lib/upstream-error.js";
import { applyUploadRelayHeaders } from "../lib/upload-relay-headers.js";
import { getRequestLogger } from "../middleware/logger-accessor.js";
import { readAddOnPurchaseRefusal, readAddOnTargetPartRefusal } from "./add-on-purchase-errors.js";
import {
  isAddOnTargetPart,
  type AddOnTargetPart,
} from "../../infrastructure/admin-client/namespaces/add-ons.js";

const FAQ_UPLOAD_PREFIX = "/uploads/faq/";
const FAQ_MEDIA_PROXY_PREFIX = "/api/v1/faq/media/";
const FAQ_MEDIA_FILE_NAME =
  /^[a-z0-9][a-z0-9._-]*\.(?:png|jpe?g|webp|gif|avif|mp4|webm|mov|ogv)$/i;
const FAQ_MEDIA_CONTENT_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/avif",
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "video/ogg",
]);

/**
 * Content router — operator-managed read-only content the SPA renders:
 *   - FAQ articles (settings → FAQ)
 *   - Plan add-ons (purchase flow extras) + add-on checkout
 *
 * FAQ + add-on listing are public (non-sensitive, needed pre-auth). A missing
 * admin client degrades to empty payloads, while configured upstream failures
 * surface as safe 502 responses. The add-on purchase endpoint requires an
 * authenticated session (WebSession reiwa_id or legacy Telegram).
 */
export function createContentRouter(deps: {
  adminClient: AdminClient | null;
  sessionStore: SessionStore | null;
  config: ReiwaConfig;
}) {
  const { adminClient, sessionStore, config } = deps;
  const requireSession = createFlexibleSessionMiddleware(sessionStore);
  const router = Router();

  // GET /api/v1/faq?locale=ru — operator-managed FAQ items.
  // Returns `{ items: [...] }` so the SPA's existing fetch shape works.
  router.get("/faq", async (req, res) => {
    // FAQ changes are operator-driven and must be visible immediately. Keep
    // browser/proxy heuristics from caching a success or a transient 502.
    res.setHeader("Cache-Control", "no-store");
    try {
      const locale =
        typeof req.query["locale"] === "string"
          ? (req.query["locale"] as string)
          : undefined;
      const items = await adminClient?.faq.getPublicFaq(locale);
      res.json({
        items: (items ?? []).map((item) => ({
          ...item,
          mediaUrls: normalizeFaqMediaUrls(item.mediaUrls),
        })),
      });
    } catch (e: unknown) {
      sendSafeError(req, res, e, 502, "FAQ unavailable", "faq/list");
    }
  });

  // GET /api/v1/legal-documents?locale=ru — the agreement / offer the operator
  // enabled, as plain text.
  //
  // Public on purpose: the sign-up form has to render these before any account
  // exists, so this is one of the few routes reachable without a session.
  //
  // Rides the FAQ channel — `no-store`, and NOT `/branding` or `/public-config`
  // — for a reason that matters here more than it does for help articles.
  // `/branding` lands in the service worker for up to 24 hours and
  // `/public-config` sits behind four cache layers including a localStorage
  // snapshot; either could show a visitor a document the operator has already
  // rewritten, or keep offering one they switched off. A legal text is the last
  // thing that should be served from a stale copy.
  //
  // An upstream outage returns 502 rather than an empty list. Empty would read
  // as "the operator requires nothing", the form would drop its checkboxes, and
  // the sign-up would then be refused by the panel with a mismatch nobody can
  // see. Failing loudly keeps the two ends telling the same story.
  router.get("/legal-documents", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const locale =
        typeof req.query["locale"] === "string"
          ? (req.query["locale"] as string)
          : undefined;
      const documents = await adminClient?.legalDocuments.list(locale);
      res.json({ documents: documents ?? [] });
    } catch (e: unknown) {
      sendSafeError(
        req,
        res,
        e,
        502,
        "Legal documents unavailable",
        "legal-documents/list",
      );
    }
  });

  // GET /api/v1/faq/media/:fileName - same-origin streaming proxy for FAQ
  // uploads stored by rezeis-admin. Browser video controls issue Range
  // requests while seeking, so the byte range and 206 metadata are preserved.
  router.get("/faq/media/:fileName", async (req, res) => {
    const rawFileName = req.params["fileName"];
    const fileName = Array.isArray(rawFileName)
      ? (rawFileName[0] ?? "")
      : (rawFileName ?? "");
    if (!isSafeFaqMediaFileName(fileName)) {
      res.status(400).json({ message: "Invalid FAQ media path" });
      return;
    }

    const range = req.get("range");
    if (range !== undefined && !isSafeSingleRange(range)) {
      res.setHeader("Accept-Ranges", "bytes");
      res.status(416).end();
      return;
    }

    try {
      const file = await adminClient?.faq.downloadMedia(fileName, range);
      if (!file) {
        res.status(404).json({ message: "FAQ media not found" });
        return;
      }

      if (file.status === 404) {
        discardStream(file.body);
        res.status(404).json({ message: "FAQ media not found" });
        return;
      }
      if (file.status === 416) {
        discardStream(file.body);
        if (file.contentRange) res.setHeader("Content-Range", file.contentRange);
        res.setHeader("Accept-Ranges", file.acceptRanges ?? "bytes");
        res.status(416).end();
        return;
      }
      if (file.status !== 200 && file.status !== 206) {
        discardStream(file.body);
        sendSafeError(
          req,
          res,
          new Error(`FAQ media upstream returned ${file.status}`),
          502,
          "FAQ media unavailable",
          "faq/media",
        );
        return;
      }
      if (!isAllowedFaqMediaContentType(file.contentType)) {
        discardStream(file.body);
        sendSafeError(
          req,
          res,
          new Error("FAQ media upstream returned an unsupported content type"),
          502,
          "FAQ media unavailable",
          "faq/media",
        );
        return;
      }
      if (file.status === 206 && file.contentRange === null) {
        discardStream(file.body);
        sendSafeError(
          req,
          res,
          new Error("FAQ media upstream omitted Content-Range for a 206 response"),
          502,
          "FAQ media unavailable",
          "faq/media",
        );
        return;
      }
      if (res.destroyed || res.writableEnded) {
        destroyStream(file.body);
        return;
      }

      res.status(file.status);
      res.setHeader("Content-Type", file.contentType!);
      if (file.contentLength !== null) {
        res.setHeader("Content-Length", String(file.contentLength));
      }
      if (file.contentRange) res.setHeader("Content-Range", file.contentRange);
      res.setHeader("Accept-Ranges", file.acceptRanges ?? "bytes");
      if (file.etag) res.setHeader("ETag", file.etag);
      if (file.lastModified) res.setHeader("Last-Modified", file.lastModified);
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      // Same `/uploads` policy as the icons / emoji / branding relays — these
      // bytes come out of the rezeis `/uploads/faq/` directory too. Header-only,
      // so the 206 status, `Content-Range` and `Content-Length` set above are
      // untouched and partial responses keep working. `Content-Disposition`
      // cannot fire here today (`FAQ_MEDIA_FILE_NAME` admits no markup
      // extension), and that is exactly why the policy is applied rather than
      // reasoned about: the day that allow-list grows, this stays correct.
      applyUploadRelayHeaders(res, fileName);

      file.body.on("error", (streamError: unknown) => {
        getRequestLogger(req).warn(
          { err: streamError, fileName },
          "GET /faq/media/:fileName stream failed",
        );
        if (!res.headersSent) res.status(502).json({ message: "FAQ media unavailable" });
        else res.destroy();
      });
      // Stop pulling from rezeis when a browser closes the accordion/page or
      // cancels video seeking before the current range has finished.
      res.once("close", () => {
        if (!res.writableEnded) destroyStream(file.body);
      });
      file.body.pipe(res);
    } catch (e: unknown) {
      sendSafeError(req, res, e, 502, "FAQ media unavailable", "faq/media");
    }
  });

  // GET /api/v1/add-ons/plan/:planId — active add-ons for a plan.
  // An upstream OUTAGE surfaces as 502 (not a masked empty catalog) so the SPA
  // can tell "no add-ons for this plan" from "backend unavailable" and show a
  // retry affordance. A NULL adminClient (not yet configured) still degrades to
  // an empty list rather than erroring.
  router.get("/add-ons/plan/:planId", async (req, res) => {
    try {
      const planId = String(req.params["planId"]);
      const addOns = await adminClient?.addOns.listForPlan(planId);
      res.json({ addOns: addOns ?? [] });
    } catch (e: unknown) {
      sendSafeError(req, res, e, 502, "Add-on catalog unavailable", "add-ons/catalog");
    }
  });

  // GET /api/v1/add-ons/subscriptions/:subscriptionId — v2 subscription-scoped
  // eligibility. Unlike the legacy plan list, an upstream OUTAGE is NOT
  // collapsed into an empty catalog: the error propagates so the client can
  // distinguish "no eligible add-ons" (availability: EMPTY) from "backend
  // unavailable". The backend remains the sole authority on eligibility/price.
  router.get(
    "/add-ons/subscriptions/:subscriptionId",
    requireSession,
    async (req: AuthRequest, res) => {
      try {
        const subscriptionId = String(req.params["subscriptionId"]);
        const result = await adminClient?.addOns.listForSubscription(
          subscriptionId,
          resolveUserIdentity(req),
        );
        res.json(result ?? { contractVersion: 2, availability: "EMPTY", target: null, addOns: [] });
      } catch (e: unknown) {
        sendSafeError(req, res, e, 502, "Add-on eligibility unavailable", "add-ons/eligibility");
      }
    },
  );

  // POST /api/v1/add-ons/subscriptions/:subscriptionId/reset-traffic — take a
  // FREE traffic reset from the subscription's allowance.
  //
  // Separate from `/add-ons/purchase` because it is not a purchase: no
  // transaction, no gateway, no settlement.
  //
  // The IDENTITY is forwarded, exactly as the sibling GET does. `requireSession`
  // proves only that some session exists; it says nothing about whose
  // subscription this is, and without the identity the panel has no way to
  // refuse. Shipped without it, this route zeroed any subscription id a caller
  // typed and burned that owner's free allowance.
  //
  // `subscription.mutate` is the access mode gate for this class of action: a
  // free reset is not a purchase, but it IS a real write to the panel, and an
  // operator who has put the platform in RESTRICTED has stopped exactly that.
  //
  // `targetPart` is for a subscription of two parts: which part's traffic is
  // reset. Read as on the purchase below, and the panel's two refusals about
  // the part come back as their code rather than as «Traffic reset unavailable».
  router.post(
    "/add-ons/subscriptions/:subscriptionId/reset-traffic",
    requireSession,
    requireMode('subscription.mutate'),
    async (req: AuthRequest, res) => {
      try {
        const subscriptionId = String(req.params["subscriptionId"]);
        const { addOnId, targetPart: requestedPart } = (req.body ?? {}) as Record<string, unknown>;
        if (typeof addOnId !== "string" || addOnId.length === 0) {
          res.status(400).json({ message: "addOnId is required" });
          return;
        }
        const targetPart = readRequestedTargetPart(requestedPart);
        if (targetPart === null) {
          res.status(400).json({ message: TARGET_PART_INVALID_MESSAGE });
          return;
        }
        const result = await adminClient?.addOns.claimFreeTrafficReset(
          subscriptionId,
          addOnId,
          resolveUserIdentity(req),
          targetPart,
        );
        res.json(result ?? { ok: false, reason: "unavailable" });
      } catch (e: unknown) {
        const refusal = readAddOnTargetPartRefusal(e);
        if (refusal !== null) {
          getRequestLogger(req).warn(
            { code: refusal.body.code, upstreamStatus: describeUpstreamError(e).status },
            "add-ons/reset-traffic refused",
          );
          res.status(refusal.status).json(refusal.body);
          return;
        }
        sendSafeError(req, res, e, 502, "Traffic reset unavailable", "add-ons/reset-traffic");
      }
    },
  );

  // POST /api/v1/add-ons/purchase — checkout an add-on top-up for an
  // existing subscription. Context-aware return URLs mirror the payments
  // route (TMA deep link vs web origin).
  //
  // `targetPart` is for a subscription issued from a plan of two parts: which
  // part the traffic is bought for. It goes on only as one of the two names
  // (`readRequestedTargetPart`); whether THIS add-on can be bought for THAT
  // part of THIS subscription is the panel's to decide, and its refusal comes
  // back as a code like the others.
  router.post(
    "/add-ons/purchase",
    requireSession,
    requireMode('purchase.addon'),
    async (req: AuthRequest, res) => {
      try {
        const { addOnId, subscriptionId, gatewayType, source } = (req.body ?? {}) as Record<
          string,
          unknown
        >;
        if (!addOnId || !subscriptionId || !gatewayType) {
          res.status(400).json({
            message: "addOnId, subscriptionId and gatewayType are required",
          });
          return;
        }
        const body = (req.body ?? {}) as Record<string, unknown>;
        const targetPart = readRequestedTargetPart(body["targetPart"]);
        if (targetPart === null) {
          res.status(400).json({ message: TARGET_PART_INVALID_MESSAGE });
          return;
        }
        const context = resolvePurchaseContext(req.context, source);
        const successUrl = buildPaymentReturnUrl({
          context,
          config,
          override: null,
        });
        const result = await adminClient?.addOns.purchase({
          identity: resolveUserIdentity(req),
          addOnId: String(addOnId),
          subscriptionId: String(subscriptionId),
          gatewayType: String(gatewayType),
          channel: context === "tma" ? "TELEGRAM" : "WEB",
          successUrl,
          failUrl: successUrl,
          expectedAddOnRevision:
            typeof body["expectedAddOnRevision"] === "number"
              ? body["expectedAddOnRevision"]
              : undefined,
          idempotencyKey:
            typeof body["idempotencyKey"] === "string" ? body["idempotencyKey"] : undefined,
          contractVersion:
            typeof body["contractVersion"] === "number" ? body["contractVersion"] : undefined,
          targetPart,
        });
        res.json(result ?? {});
      } catch (e: unknown) {
        // A refusal the panel names — an add-on withdrawn or changed while the
        // page was open, a lapsed subscription, a payment method switched off —
        // goes to the page as its code and a fixed sentence, so it can say
        // what to do next. Only the allowlist in `add-on-purchase-errors.ts`;
        // the panel's own words stay in this log line and nowhere else.
        const refusal = readAddOnPurchaseRefusal(e);
        if (refusal !== null) {
          getRequestLogger(req).warn(
            { code: refusal.body.code, upstreamStatus: describeUpstreamError(e).status },
            "add-ons/purchase refused",
          );
          res.status(refusal.status).json(refusal.body);
          return;
        }
        sendSafeError(req, res, e, 400, "Add-on purchase failed", "add-ons/purchase");
      }
    },
  );

  return router;
}

const TARGET_PART_INVALID_MESSAGE = "targetPart must be 'primary' or 'secondary'";

/**
 * `targetPart` as a request body carries it: the part when it names one of the
 * two, `undefined` when the key is not there at all — a subscription of one
 * part, or an item whose part the panel infers — and `null` for anything else,
 * which the route refuses.
 *
 * Refused rather than dropped: a value the browser sent and this route did not
 * understand is a choice the customer made and would not get. Sent on without
 * it, the panel would infer the only part there is, or refuse for want of one.
 */
function readRequestedTargetPart(value: unknown): AddOnTargetPart | undefined | null {
  if (value === undefined) return undefined;
  return isAddOnTargetPart(value) ? value : null;
}

/** Rewrites admin-host-relative FAQ uploads to the public Reiwa origin. */
export function normalizeFaqMediaUrls(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const normalized: string[] = [];
  for (const entry of value) {
    if (typeof entry !== "string") continue;
    const url = entry.trim();
    if (url.startsWith(FAQ_UPLOAD_PREFIX)) {
      const fileName = url.slice(FAQ_UPLOAD_PREFIX.length);
      if (isSafeFaqMediaFileName(fileName)) {
        normalized.push(`${FAQ_MEDIA_PROXY_PREFIX}${encodeURIComponent(fileName)}`);
      }
      continue;
    }
    if (url.startsWith(FAQ_MEDIA_PROXY_PREFIX)) {
      const encodedFileName = url.slice(FAQ_MEDIA_PROXY_PREFIX.length);
      try {
        const fileName = decodeURIComponent(encodedFileName);
        if (isSafeFaqMediaFileName(fileName)) {
          normalized.push(`${FAQ_MEDIA_PROXY_PREFIX}${encodeURIComponent(fileName)}`);
        }
      } catch {
        // Malformed percent-encoding is an invalid media reference.
      }
      continue;
    }
    if (isExternalHttpsUrl(url)) normalized.push(url);
  }
  return normalized;
}

function isSafeFaqMediaFileName(fileName: string): boolean {
  return (
    fileName.length > 0 &&
    fileName.length <= 180 &&
    !fileName.includes("..") &&
    !fileName.includes("/") &&
    !fileName.includes("\\") &&
    FAQ_MEDIA_FILE_NAME.test(fileName)
  );
}

function isSafeSingleRange(value: string): boolean {
  if (value.length > 128) return false;
  const match = /^bytes=(\d*)-(\d*)$/.exec(value.trim());
  return match !== null && (match[1]!.length > 0 || match[2]!.length > 0);
}

function isAllowedFaqMediaContentType(value: string | null): boolean {
  if (value === null) return false;
  return FAQ_MEDIA_CONTENT_TYPES.has(value.split(";", 1)[0]!.trim().toLowerCase());
}

function isExternalHttpsUrl(value: string): boolean {
  if (!/^https:\/\//i.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.username.length === 0 && url.password.length === 0;
  } catch {
    return false;
  }
}

function discardStream(body: NodeJS.ReadableStream): void {
  const readable = body as NodeJS.ReadableStream & { resume?: () => unknown };
  readable.resume?.();
}

function destroyStream(body: NodeJS.ReadableStream): void {
  const readable = body as NodeJS.ReadableStream & { destroy?: () => unknown };
  readable.destroy?.();
}
