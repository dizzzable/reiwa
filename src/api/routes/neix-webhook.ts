import { Router, raw } from "express";
import { apiLimiter } from "../middleware/rate-limit.js";

const endpoint = "/connect/v1/webhook";

/** NEIX registers paths on the verified cabinet origin. Only Rezeis holds verification keys. */
export function createNeixWebhookRouter(panelOrigin: string, send: typeof fetch = fetch) {
  const router = Router();
  const target = new URL("/api/neix-connect/webhook", panelOrigin);
  router.post(endpoint, apiLimiter, (req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (req.originalUrl !== endpoint || !req.is("application/json") ||
        (req.get("content-encoding") ?? "identity") !== "identity") return res.status(400).end();
    next();
  }, raw({ type: "application/json", limit: "16kb", inflate: false }), async (req, res) => {
    const id = req.get("webhook-id");
    const timestamp = req.get("webhook-timestamp");
    const signature = req.get("webhook-signature");
    if (!id || !/^[A-Za-z0-9_-]{1,96}$/.test(id) || !timestamp || !/^\d{1,12}$/.test(timestamp) ||
        !signature || signature.length > 2048 || !Buffer.isBuffer(req.body) || !req.body.length) {
      return res.status(400).end();
    }
    try {
      // No forwarded cookies, authorization headers, redirects, automatic retries or JSON conversion.
      const reply = await send(target, {
        method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5000),
        headers: { "content-type": "application/json", "webhook-id": id, "webhook-timestamp": timestamp,
          "webhook-signature": signature },
        body: new Uint8Array(req.body),
      });
      await reply.body?.cancel();
      res.status([204, 400, 401, 403, 413, 429].includes(reply.status) ? reply.status : 503).end();
    } catch {
      res.status(503).end();
    }
  });
  return router;
}
