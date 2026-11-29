import type { Request, RequestHandler, Response } from "express";

import {
  readSubscriptionClientHeaders,
  type SubscriptionClientHeaders,
} from "../../core/subscription-client-headers.js";
import { describeUpstreamError } from "../lib/upstream-error.js";
import { isBrowserNavigation } from "../middleware/rate-limit.js";

const TOKEN = /^[A-Za-z0-9_-]{16,64}$/;

/**
 * The headers of the panel's answer this route sets on its own response: the
 * ones a VPN app reads a subscription by, and Remnawave's word on the HWID
 * device limit (https://docs.rw/docs/features/hwid-device-limit).
 *
 * An allow-list on this side too, although the panel already answers with
 * one. The answer is served from the origin the cabinet's own session lives
 * on, and the names come out of a JSON body: whatever was in it used to be
 * set as it was. `set-cookie` or `location` from there would be the cabinet
 * saying it; `content-length`, `content-encoding` or `transfer-encoding`
 * describe bytes that are not the ones sent here, and one of them is enough
 * to cut the subscription short or make the app unzip plain text.
 * `Content-Type` is not in the list: it is set apart, below.
 *
 * ── MIRROR, NOT A SHARED MODULE ─────────────────────────────────────────────
 * A hand-copy of `MERGED_SUBSCRIPTION_HEADERS` in
 *   rezeis/rezeis-admin/src/modules/subscription-parts/services/merged-subscription.service.ts
 * A header the panel starts to relay is dropped here until it is added here.
 */
const RELAYED_HEADERS = [
  "content-disposition",
  "subscription-userinfo",
  "profile-title",
  "profile-update-interval",
  "profile-web-page-url",
  "support-url",
  "announce",
  "routing",
  "x-hwid-active",
  "x-hwid-not-supported",
  "x-hwid-max-devices-reached",
  "x-hwid-limit",
] as const;

/**
 * The types Remnawave serves a subscription as: `text/plain` for a list of
 * links, `text/yaml` for a Clash config, `application/json` for a sing-box
 * config and for an Xray JSON subscription. The merged body keeps the first
 * part's format, so the first part's type is the right one for it.
 *
 * Anything else - and no type at all - goes out as plain text. Express types
 * a string it is given no type for as `text/html`, and Remnawave answers a
 * request it takes for a browser's with a page; either way the body would be
 * a document on the cabinet's origin.
 */
const SUBSCRIPTION_CONTENT_TYPE = /^(?:text\/plain|text\/yaml|application\/json)\s*(?:;|$)/i;
const FALLBACK_CONTENT_TYPE = "text/plain; charset=utf-8";

// What Node will put on the wire. Anything else makes `setHeader` throw.
const SENDABLE_HEADER_VALUE = /^[\t\x20-\x7E\x80-\xFF]*$/;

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
      const subscription = readAnswer(answer);
      if (subscription === null) {
        res.status(502).end();
        return;
      }
      for (const name of RELAYED_HEADERS) {
        const value = subscription.headers.get(name);
        // One header that cannot be sent is left out; the subscription is not.
        if (isSendable(value)) res.setHeader(name, value);
      }
      const type = subscription.headers.get("content-type");
      res.setHeader(
        "Content-Type",
        isSendable(type) && SUBSCRIPTION_CONTENT_TYPE.test(type) ? type : FALLBACK_CONTENT_TYPE,
      );
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", "no-store");
      res.status(200).send(subscription.body);
    } catch (err: unknown) {
      res.status(describeUpstreamError(err).status === 404 ? 404 : 502).end();
    }
  };
}

/**
 * The panel's answer as far as it can be trusted to be one: a body that is
 * text, and headers by their lower-case names. The answer is JSON read off the
 * wire, typed by nothing but a cast.
 */
function readAnswer(answer: unknown): { readonly body: string; readonly headers: ReadonlyMap<string, unknown> } | null {
  if (typeof answer !== "object" || answer === null) return null;
  const { body, headers } = answer as { readonly body?: unknown; readonly headers?: unknown };
  if (typeof body !== "string" || typeof headers !== "object" || headers === null) return null;
  return {
    body,
    headers: new Map(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value])),
  };
}

function isSendable(value: unknown): value is string {
  return typeof value === "string" && SENDABLE_HEADER_VALUE.test(value);
}
