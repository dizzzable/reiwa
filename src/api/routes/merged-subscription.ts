import type { Request, RequestHandler, Response } from "express";

import { describeUpstreamError } from "../lib/upstream-error.js";
import { isBrowserNavigation } from "../middleware/rate-limit.js";

const TOKEN = /^[A-Za-z0-9_-]{16,64}$/;

export interface MergedSubscriptionReader {
  readMergedSubscription(
    token: string,
    userAgent: string | null,
  ): Promise<{ readonly body: string; readonly headers: Readonly<Record<string, string>> }>;
}

export function createMergedSubscriptionHandler(reader: MergedSubscriptionReader | null): RequestHandler {
  return async (req: Request, res: Response) => {
    const token = String(req.params["token"] ?? "");
    if (!TOKEN.test(token) || reader === null) {
      res.status(404).end();
      return;
    }
    if (isBrowserNavigation(req)) {
      res.redirect(302, "/");
      return;
    }
    try {
      const answer = await reader.readMergedSubscription(token, req.get("user-agent") ?? null);
      for (const [name, value] of Object.entries(answer.headers)) res.setHeader(name, value);
      res.setHeader("Cache-Control", "no-store");
      res.status(200).send(answer.body);
    } catch (err: unknown) {
      res.status(describeUpstreamError(err).status === 404 ? 404 : 502).end();
    }
  };
}
