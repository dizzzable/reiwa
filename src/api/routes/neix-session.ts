import { Router, urlencoded, type Response } from "express";
import { z } from "zod";
import type { AdminClient } from "../../lib/admin-client.js";
import { cabinetHeaders, cabinetPage, verifiedCommand } from "./neix-cabinet.js";
import { describeUpstreamError } from "../lib/upstream-error.js";

const sessionCookie = "neix_connect_session";
const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const codeForm = z.strictObject({ code: z.string().min(22).max(512).regex(/^[A-Za-z0-9_-]+$/) });
const issued = z.strictObject({ session: token, expiresIn: z.number().int().min(1).max(300) });

const cookie = { httpOnly: true, secure: true, sameSite: "strict", path: "/connect" } as const;

function refused(res: Response, error: unknown) {
  const { status } = describeUpstreamError(error);
  res.status(status && [400, 401, 403, 404, 409, 410, 422, 429].includes(status) ? status : 503).end();
}

/** Mounted BEFORE the ordinary cabinet session middleware. Never refresh or create account cookies here. */
export function createNeixSessionRouter(user: Pick<AdminClient["user"], "neixConnectSession">, origin: string) {
  const router = Router();
  router.post("/connect/v1/session", (req, res, next) => {
    res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
    if (req.originalUrl.includes("?") || !req.is("application/x-www-form-urlencoded")) return res.status(400).end();
    const source = req.get("origin");
    if ((source && source !== "null" && source !== origin) || req.get("sec-fetch-site") === "cross-site") {
      return res.status(403).end();
    }
    next();
  }, urlencoded({ extended: false, limit: "2kb", parameterLimit: 2 }), async (req, res) => {
    const input = codeForm.safeParse(req.body);
    if (!input.success) return res.status(400).end();
    try {
      const result = issued.parse(await user.neixConnectSession(input.data));
      res.cookie(sessionCookie, result.session, { ...cookie, maxAge: result.expiresIn * 1000 });
      res.status(204).end();
    } catch (error) {
      refused(res, error);
    }
  });
  router.post("/connect/v1/action", urlencoded({ extended: false, limit: "4kb", parameterLimit: 10 }), async (req, res) => {
    cabinetHeaders(res);
    const parsed = token.safeParse(req.cookies?.[sessionCookie]);
    if (!parsed.success) return res.status(401).end();
    if (req.originalUrl.includes("?") || req.get("origin") !== origin || !req.is("application/x-www-form-urlencoded")) {
      return res.status(403).end();
    }
    const command = verifiedCommand(req.body, parsed.data);
    if (!command) return res.status(403).end();
    const ru = req.acceptsLanguages("ru", "en") !== "en";
    try {
      const result = await user.neixConnectSession({ session: parsed.data, command });
      if (command.kind === "logout" || command.kind === "disconnect") res.clearCookie(sessionCookie, cookie);
      cabinetPage(res, ru, parsed.data, result);
    } catch (error) {
      const { status } = describeUpstreamError(error);
      if (status === 401 || status === 403 || status === 410) {
        res.clearCookie(sessionCookie, cookie);
        return refused(res, error);
      }
      const message = status === 409
        ? (ru ? "Условия изменились. Проверьте стоимость заново." : "Terms changed. Please review the price again.")
        : (ru ? "Не удалось выполнить действие. Проверьте подписку в кабинете." : "Unable to complete the action. Check your subscription.");
      res.status(status === 409 ? 409 : 503).type("html").send(`<!doctype html><meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1"><p>${message}</p>
        <a href="/connect">${ru ? "К подписке" : "Back to subscription"}</a>`);
    }
  });
  router.get("/connect", async (req, res, next) => {
    if ("attemptId" in req.query) return next();
    cabinetHeaders(res);
    const parsed = token.safeParse(req.cookies?.[sessionCookie]);
    if (!parsed.success || req.originalUrl.includes("?")) return res.status(401).end();
    try {
      const result = await user.neixConnectSession({ session: parsed.data });
      cabinetPage(res, req.acceptsLanguages("ru", "en") !== "en", parsed.data, result);
    } catch (error) {
      res.clearCookie(sessionCookie, cookie);
      if ((describeUpstreamError(error).status ?? 503) >= 500) {
        const ru = req.acceptsLanguages("ru", "en") !== "en";
        res.status(503).type("html").send(`<!doctype html><meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1">
          <p>${ru ? "Вход через NEIX временно недоступен." : "NEIX sign-in is temporarily unavailable."}</p>
          <a href="/">${ru ? "Открыть обычный кабинет" : "Open the regular cabinet"}</a>`);
        return;
      }
      refused(res, error);
    }
  });
  return router;
}
