import { Router, Request, Response } from "express";
import { z } from "zod";
import type { AdminClient } from "../../lib/admin-client.js";
import type { WebSessionStore } from "../../infrastructure/redis/session.js";
import type { ReiwaConfig } from "../../config.js";
import { getRequestLogger } from "../middleware/logger-accessor.js";
import { describeUpstreamError, isUpstreamStatus } from "../lib/upstream-error.js";

// ── Zod Schemas ─────────────────────────────────────────────────────────────

const pushSubscribeSchema = z.object({
  endpoint: z.string().url("Endpoint must be a valid URL"),
  keys: z.object({
    p256dh: z.string().min(1, "p256dh key is required"),
    auth: z.string().min(1, "auth key is required"),
  }),
  userAgent: z.string().max(512).optional(),
});

const pushUnsubscribeSchema = z.object({
  endpoint: z.string().url("Endpoint must be a valid URL"),
});

// ── Router Factory ──────────────────────────────────────────────────────────

export function createPushRouter(deps: {
  adminClient: AdminClient | null;
  webSessionStore: WebSessionStore | null;
  config: ReiwaConfig;
}) {
  const { adminClient } = deps;
  const router = Router();

  // ── GET /api/v1/push/public-key ────────────────────────────────────────────
  //
  // Returns the operator-configured VAPID public key. The SPA calls
  // this once before invoking `pushManager.subscribe(...)`. Empty
  // string means push is disabled — the SPA should hide its opt-in
  // UI rather than try to subscribe with no key.
  router.get("/push/public-key", async (req: Request, res: Response) => {
    try {
      if (!adminClient) {
        res.json({ publicKey: "" });
        return;
      }
      const result = await adminClient.push.getPublicKey();
      res.json(result);
    } catch (e: unknown) {
      getRequestLogger(req).error({ err: e }, "push/public-key failed");
      res.json({ publicKey: "" });
    }
  });

  // ── POST /api/v1/push/subscribe ─────────────────────────────────────────────
  router.post("/push/subscribe", async (req: Request, res: Response) => {
    try {
      // Require authentication
      if (!req.webSession || !req.webSessionId) {
        res.status(401).json({ message: "Unauthorized" });
        return;
      }

      // Validate request body with Zod. Accept either the wrapped
      // `{ subscription: { endpoint, keys } }` shape (legacy SPA
      // bundles still in service-worker cache) OR the flat
      // `{ endpoint, keys, userAgent }` shape (new SPA).
      const flat = pushSubscribeSchema.safeParse(req.body);
      let endpoint: string;
      let p256dh: string;
      let auth: string;
      let userAgent: string | undefined;
      if (flat.success) {
        endpoint = flat.data.endpoint;
        p256dh = flat.data.keys.p256dh;
        auth = flat.data.keys.auth;
        userAgent = flat.data.userAgent;
      } else {
        const wrapped = z.object({
          subscription: z.object({
            endpoint: z.string().url(),
            keys: z.object({
              p256dh: z.string().min(1),
              auth: z.string().min(1),
            }),
          }),
        }).safeParse(req.body);
        if (!wrapped.success) {
          res.status(400).json({
            message: "Validation failed",
            errors: flat.error.issues.map((i) => ({
              field: i.path.join("."),
              message: i.message,
            })),
          });
          return;
        }
        endpoint = wrapped.data.subscription.endpoint;
        p256dh = wrapped.data.subscription.keys.p256dh;
        auth = wrapped.data.subscription.keys.auth;
      }

      if (!adminClient) {
        res.status(503).json({ message: "Service unavailable. Please retry after 30 seconds." });
        return;
      }

      const userId = req.webSession.userId;
      const result = await adminClient.push.subscribe(
        userId,
        { endpoint, keys: { p256dh, auth } },
        userAgent,
      );

      res.json({ success: result.success });
    } catch (e: unknown) {
      const { message: errMsg } = describeUpstreamError(e);

      if (isUpstreamStatus(e, 409) || errMsg.toLowerCase().includes("limit")) {
        res.status(409).json({ message: "Maximum push subscriptions reached" });
        return;
      }
      if (isUpstreamStatus(e, 503) || errMsg.includes("unavailable")) {
        res.status(503).json({ message: "Service unavailable. Please retry after 30 seconds." });
        return;
      }

      getRequestLogger(req).error({ err: errMsg }, "push/subscribe failed");
      res.status(500).json({ message: "Internal server error" });
    }
  });

  // ── POST /api/v1/push/unsubscribe ──────────────────────────────────────────
  //
  // POST instead of DELETE because some proxies strip the body from
  // DELETE requests, and we need the endpoint in the body to identify
  // which subscription to remove.
  router.post("/push/unsubscribe", async (req: Request, res: Response) => {
    try {
      if (!req.webSession || !req.webSessionId) {
        res.status(401).json({ message: "Unauthorized" });
        return;
      }
      const parsed = pushUnsubscribeSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          message: "Validation failed",
          errors: parsed.error.issues.map((i) => ({
            field: i.path.join("."),
            message: i.message,
          })),
        });
        return;
      }
      if (!adminClient) {
        res.status(503).json({ message: "Service unavailable. Please retry after 30 seconds." });
        return;
      }
      const userId = req.webSession.userId;
      const { endpoint } = parsed.data;
      try {
        const result = await adminClient.push.unsubscribe(userId, endpoint);
        res.json({ success: result.success });
      } catch (unsubErr: unknown) {
        const { message: unsubErrMsg } = describeUpstreamError(unsubErr);
        if (isUpstreamStatus(unsubErr, 404)) {
          // Already removed — idempotent success.
          res.json({ success: true });
          return;
        }
        getRequestLogger(req).error(
          { err: unsubErrMsg },
          "push/unsubscribe upstream failed",
        );
        res.status(502).json({
          message: "Failed to remove subscription",
          retained: true,
        });
      }
    } catch (e: unknown) {
      getRequestLogger(req).error({ err: e }, "push/unsubscribe failed");
      res.status(500).json({ message: "Internal server error" });
    }
  });

  // ── GET /api/v1/push/subscriptions ─────────────────────────────────────────
  //
  // The browsers this account has push bound to. The screen had one switch that
  // meant "this browser" and nothing else, while a push could be going to an
  // old phone with no way to see it — let alone remove it.
  //
  // Account-scoped: the id comes from the verified session, never from the
  // query, so one subscriber cannot enumerate another's devices. The panel
  // answers with the endpoint's HOST only (an endpoint is a capability URL).
  router.get("/push/subscriptions", async (req: Request, res: Response) => {
    if (!req.webSession || !req.webSessionId) {
      res.status(401).json({ message: "Unauthorized" });
      return;
    }
    if (!adminClient) {
      res.status(503).json({ message: "Service unavailable. Please retry after 30 seconds." });
      return;
    }
    try {
      const result = await adminClient.push.listSubscriptions(req.webSession.userId);
      res.json({ subscriptions: result.subscriptions });
    } catch (e: unknown) {
      // A panel older than this route answers 404: draw nothing rather than an
      // error on a screen that otherwise works.
      if (isUpstreamStatus(e, 404)) {
        res.json({ subscriptions: [] });
        return;
      }
      getRequestLogger(req).error(
        { err: describeUpstreamError(e).message },
        "push/subscriptions failed",
      );
      res.status(502).json({ message: "Failed to load subscriptions" });
    }
  });

  // ── DELETE /api/v1/push/subscriptions/:id ──────────────────────────────────
  //
  // Scoping is the panel's (`userId` + id in one WHERE clause), and the id here
  // is one the panel itself issued to this account.
  router.delete("/push/subscriptions/:id", async (req: Request, res: Response) => {
    if (!req.webSession || !req.webSessionId) {
      res.status(401).json({ message: "Unauthorized" });
      return;
    }
    if (!adminClient) {
      res.status(503).json({ message: "Service unavailable. Please retry after 30 seconds." });
      return;
    }
    const subscriptionId = String(req.params["id"] ?? "");
    if (subscriptionId.length === 0) {
      res.status(400).json({ message: "id is required" });
      return;
    }
    try {
      await adminClient.push.removeSubscription(req.webSession.userId, subscriptionId);
      res.json({ success: true });
    } catch (e: unknown) {
      if (isUpstreamStatus(e, 404)) {
        // Already removed is the outcome that was asked for.
        res.json({ success: true });
        return;
      }
      getRequestLogger(req).error(
        { err: describeUpstreamError(e).message },
        "push/subscriptions/:id failed",
      );
      res.status(502).json({ message: "Failed to remove the subscription" });
    }
  });

  return router;
}
