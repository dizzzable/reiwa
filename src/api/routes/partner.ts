import { Router } from "express";
import type { AdminClient } from "../../lib/admin-client.js";
import type { SessionStore } from "../../lib/session-store.js";
import type { ReiwaConfig } from "../../config.js";
import { createFlexibleSessionMiddleware, type AuthRequest } from "../middleware/session.js";
import { createFreshSessionCheck } from "../middleware/fresh-session-check.js";
import { resolvePurchaseChannel, resolveUserIdentity } from "../middleware/user-identity.js";
import { sendSafeError } from "../lib/error-response.js";
import { describeUpstreamError, isUpstreamStatus } from "../lib/upstream-error.js";
import { extractCheckoutRefusalCode, extractSubscriptionLimitCode } from "./payments-errors.js";
import {
  readBalanceHoldRefusal,
  readPartnerBalanceAddOnRefusal,
  readPartnerWithdrawalRefusal,
} from "./partner-errors.js";
import { readAddOnPurchaseRefusal } from "./add-on-purchase-errors.js";
import { requireMode } from "../middleware/access-mode.js";
import { getRequestLogger } from "../middleware/logger-accessor.js";
import { isAddOnTargetPart } from "../../infrastructure/admin-client/namespaces/add-ons.js";

export function createPartnerRouter(deps: {
  adminClient: AdminClient | null;
  sessionStore: SessionStore | null;
  config: ReiwaConfig;
}) {
  const { adminClient, sessionStore } = deps;
  const requireSession = createFlexibleSessionMiddleware(sessionStore);
  // Money leaves the balance on the two POSTs below: a session signed out a
  // moment ago must not get its last minute in (`fresh-session-check.ts`).
  const requireFreshSession = createFreshSessionCheck(adminClient?.webAuth ?? null);
  const router = Router();

  // GET /api/v1/partner/info
  router.get("/partner/info", requireSession, async (req: AuthRequest, res) => {
    try {
      const result = await adminClient?.partner.getInfo(resolveUserIdentity(req));
      res.json(result ?? null);
    } catch {
      res.json(null);
    }
  });

  // POST /api/v1/partner/pay — pay for a subscription with the partner balance.
  router.post("/partner/pay", requireSession, requireFreshSession, async (req: AuthRequest, res) => {
    try {
      const { purchaseType, planId, durationDays, subscriptionId, deviceType } =
        (req.body ?? {}) as Record<string, unknown>;
      if (!purchaseType || !planId || durationDays === undefined) {
        res.status(400).json({ message: "purchaseType, planId and durationDays are required" });
        return;
      }
      const channel = resolvePurchaseChannel(req.context);
      const result = await adminClient?.payments.payWithPartnerBalance(resolveUserIdentity(req), {
        purchaseType: String(purchaseType) as "NEW" | "ADDITIONAL" | "RENEW" | "UPGRADE",
        planId: String(planId),
        durationDays: Number(durationDays),
        subscriptionId:
          typeof subscriptionId === "string" && subscriptionId.length > 0 ? subscriptionId : undefined,
        channel,
        deviceType: typeof deviceType === "string" && deviceType.length > 0 ? deviceType : undefined,
      });
      res.json(result ?? {});
    } catch (e: unknown) {
      // The balance on hold after a password recovery: forwarded with its code
      // and end, so the page can say it is temporary and until when.
      const hold = readBalanceHoldRefusal(e);
      if (hold !== null) {
        res.status(400).json(hold);
        return;
      }
      // Same capacity gate as gateway checkout (createDraft NEW/ADDITIONAL).
      // Surface the typed code so the SPA shows "limit reached", not a generic
      // balance failure.
      if (isUpstreamStatus(e, 400)) {
        const body = describeUpstreamError(e).message;
        const code = extractSubscriptionLimitCode(body);
        if (code === "SUBSCRIPTION_LIMIT_REACHED") {
          res.status(400).json({
            code: "SUBSCRIPTION_LIMIT_REACHED",
            message: "Subscription limit reached",
          });
          return;
        }
        // Its sibling at the same draft guard: the buyer holds a trial, and the
        // payment has to convert it. Typed, so the page re-prices the purchase
        // as that conversion instead of reporting a failed balance payment.
        if (extractCheckoutRefusalCode(body) === "TRIAL_UPGRADE_REQUIRED") {
          res.status(400).json({
            code: "TRIAL_UPGRADE_REQUIRED",
            message: "The purchase converts the trial subscription",
          });
          return;
        }
        // A renewal paid from the balance for a subscription with no end date,
        // which is never renewed: typed, so the renewal page says why instead
        // of reporting a failed balance payment. Nothing left the balance.
        if (extractCheckoutRefusalCode(body) === "SUBSCRIPTION_IS_LIFETIME") {
          res.status(400).json({
            code: "SUBSCRIPTION_IS_LIFETIME",
            message: "The subscription has no end date and is never renewed.",
          });
          return;
        }
      }
      sendSafeError(req, res, e, 400, "Partner balance payment failed", "partner/pay");
    }
  });

  // POST /api/v1/partner/pay-addon — buy an add-on with the partner balance.
  //
  // Debited and delivered by the panel at once (`payAddOn`), so a fresh
  // session answer first, like the other balance purchase, and the add-on
  // purchase gate of the access mode, like the add-on checkout. The key is
  // required: the page mints one per attempt, and a repeat of the same press
  // is answered by the panel as a replay, never a second debit.
  router.post(
    "/partner/pay-addon",
    requireSession,
    requireFreshSession,
    requireMode("purchase.addon"),
    async (req: AuthRequest, res) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const { addOnId, subscriptionId, idempotencyKey, targetPart } = body;
        if (
          typeof addOnId !== "string" ||
          addOnId.length === 0 ||
          typeof subscriptionId !== "string" ||
          subscriptionId.length === 0 ||
          typeof idempotencyKey !== "string" ||
          idempotencyKey.length === 0 ||
          idempotencyKey.length > 128
        ) {
          res.status(400).json({ message: "addOnId, subscriptionId and idempotencyKey are required" });
          return;
        }
        if (targetPart !== undefined && !isAddOnTargetPart(targetPart)) {
          res.status(400).json({ message: "targetPart must be 'primary' or 'secondary'" });
          return;
        }
        const result = await adminClient?.addOns.purchaseWithPartnerBalance({
          identity: resolveUserIdentity(req),
          addOnId,
          subscriptionId,
          idempotencyKey,
          channel: resolvePurchaseChannel(req.context),
          expectedAddOnRevision:
            typeof body["expectedAddOnRevision"] === "number" ? body["expectedAddOnRevision"] : undefined,
          contractVersion: typeof body["contractVersion"] === "number" ? body["contractVersion"] : undefined,
          ...(targetPart === undefined ? {} : { targetPart }),
        });
        if (result === undefined) {
          res.status(503).json({ message: "Partner balance payment unavailable" });
          return;
        }
        res.json(result);
      } catch (e: unknown) {
        const hold = readBalanceHoldRefusal(e);
        if (hold !== null) {
          res.status(400).json(hold);
          return;
        }
        // About the balance, then about the add-on (the checkout's own table).
        const refusal = readPartnerBalanceAddOnRefusal(e) ?? readAddOnPurchaseRefusal(e);
        if (refusal !== null) {
          getRequestLogger(req).warn(
            { code: refusal.body.code, upstreamStatus: describeUpstreamError(e).status },
            "partner/pay-addon refused",
          );
          res.status(refusal.status).json(refusal.body);
          return;
        }
        sendSafeError(req, res, e, 400, "Partner balance payment failed", "partner/pay-addon");
      }
    },
  );

  // GET /api/v1/partner/status
  // Lightweight check used by the bottom-nav to switch between the Referral
  // and Partner tab on every dashboard mount. Returns `{ isActive: false }`
  // for the vast majority of users without partner activation.
  router.get("/partner/status", requireSession, async (req: AuthRequest, res) => {
    try {
      const result = await adminClient?.partner.getStatus(resolveUserIdentity(req));
      res.json(result ?? { isActive: false });
    } catch {
      res.json({ isActive: false });
    }
  });

  // GET /api/v1/partner/earnings
  router.get("/partner/earnings", requireSession, async (req: AuthRequest, res) => {
    try {
      const result = await adminClient?.partner.getEarnings(resolveUserIdentity(req));
      res.json(result ?? { earnings: [] });
    } catch {
      res.json({ earnings: [] });
    }
  });

  // GET /api/v1/partner/referrals?page&limit — paginated referred-users list
  router.get("/partner/referrals", requireSession, async (req: AuthRequest, res) => {
    try {
      const page = Number(req.query["page"]) || 1;
      const limit = Number(req.query["limit"]) || 6;
      const result = await adminClient?.partner.getReferrals(
        resolveUserIdentity(req),
        page,
        limit,
      );
      res.json(result ?? { items: [], total: 0, page, limit });
    } catch {
      res.json({ items: [], total: 0, page: 1, limit: 6 });
    }
  });

  // GET /api/v1/partner/withdrawals
  router.get("/partner/withdrawals", requireSession, async (req: AuthRequest, res) => {
    try {
      const result = await adminClient?.partner.getWithdrawals(resolveUserIdentity(req));
      res.json(result ?? { withdrawals: [] });
    } catch {
      res.json({ withdrawals: [] });
    }
  });

  // POST /api/v1/partner/withdraw
  router.post("/partner/withdraw", requireSession, requireFreshSession, async (req: AuthRequest, res) => {
    try {
      const { amount, method, requisites } = (req.body ?? {}) as Record<string, unknown>;
      if (!amount || !method || !requisites) {
        res.status(400).json({ message: "amount, method and requisites are required" });
        return;
      }
      const result = await adminClient?.partner.createWithdrawal(resolveUserIdentity(req), {
        amount: Number(amount),
        method: String(method),
        requisites: String(requisites),
      });
      res.json(result ?? {});
    } catch (e: unknown) {
      // The same hold, the same answer as `/partner/pay` above.
      const hold = readBalanceHoldRefusal(e);
      if (hold !== null) {
        res.status(400).json(hold);
        return;
      }
      // Every other refusal the panel names: its code, its status, and for the
      // minimum the minimum — so the dialog can say which one it was.
      const refusal = readPartnerWithdrawalRefusal(e);
      if (refusal !== null) {
        res.status(refusal.status).json(refusal.body);
        return;
      }
      sendSafeError(req, res, e, 400, "Withdrawal request failed", "partner/withdraw");
    }
  });

  // POST /api/v1/partner/withdrawals/:withdrawalId/cancel
  //
  // The customer calls back a payout they have not been paid for. The panel
  // credits the amount back (it was taken at request time) and moves the
  // request to CANCELED; only a PENDING one can move, so an approved request
  // answers 4xx and the cabinet shows the panel's reason.
  router.post(
    "/partner/withdrawals/:withdrawalId/cancel",
    requireSession,
    async (req: AuthRequest, res) => {
      try {
        const withdrawalId = String(req.params["withdrawalId"] ?? "");
        if (withdrawalId.length === 0) {
          res.status(400).json({ message: "withdrawalId is required" });
          return;
        }
        const result = await adminClient?.partner.cancelWithdrawal(
          resolveUserIdentity(req),
          withdrawalId,
        );
        res.json(result ?? {});
      } catch (e: unknown) {
        sendSafeError(req, res, e, 400, "Withdrawal cancellation failed", "partner/withdrawals/cancel");
      }
    },
  );

  // GET /api/v1/subscription/trial/eligibility
  router.get("/subscription/trial/eligibility", requireSession, async (req: AuthRequest, res) => {
    try {
      const result = await adminClient?.trial.getEligibility(resolveUserIdentity(req));
      res.json(result ?? { eligible: false, reason: "UNKNOWN" });
    } catch {
      res.json({ eligible: false, reason: "ERROR" });
    }
  });

  // POST /api/v1/subscription/trial
  router.post("/subscription/trial", requireSession, async (req: AuthRequest, res) => {
    try {
      const result = await adminClient?.trial.activate(resolveUserIdentity(req));
      res.json(result ?? {});
    } catch (e: unknown) {
      sendSafeError(req, res, e, 400, "Trial activation failed", "partner/trial");
    }
  });

  return router;
}
