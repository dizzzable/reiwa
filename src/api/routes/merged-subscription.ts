import type { Request, RequestHandler, Response } from "express";

import {
  readSubscriptionClientHeaders,
  type SubscriptionClientHeaders,
} from "../../core/subscription-client-headers.js";
import { describeUpstreamError } from "../lib/upstream-error.js";
import { isBrowserNavigation } from "../middleware/rate-limit.js";

const TOKEN = /^[A-Za-z0-9_-]{16,64}$/;

export interface MergedSubscriptionReader {
  /**
   * `clientHeaders` is what the app said about itself: its User-Agent, which
   * decides the format Remnawave answers in, and the HWID device headers its
   * device limit counts by (`core/subscription-client-headers.ts`).
   */
  readMergedSubscription(
    token: string,
    clientHeaders: SubscriptionClientHeaders,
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
      const answer = await reader.readMergedSubscription(
        token,
        readSubscriptionClientHeaders((name) => req.get(name)),
      );
      for (const [name, value] of Object.entries(answer.headers)) res.setHeader(name, value);
      res.setHeader("Cache-Control", "no-store");
      res.status(200).send(answer.body);
    } catch (err: unknown) {
      res.status(describeUpstreamError(err).status === 404 ? 404 : 502).end();
    }
  };
}
