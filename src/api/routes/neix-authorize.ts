import { createHmac, timingSafeEqual } from "node:crypto";
import { Router, urlencoded, type Response } from "express";
import { z } from "zod";
import type { AdminClient } from "../../lib/admin-client.js";
import { isSignedOutBy } from "../../infrastructure/redis/session.js";
import { askSessionState } from "../lib/session-revocation.js";
import { describeUpstreamError } from "../lib/upstream-error.js";

export interface NeixStand {
  cabinetOrigin: string;
  issuer: string;
  loopbackPath: string;
  httpsRedirects: readonly string[];
}

export function connectCabinet(
  config: Pick<import("../../core/config/index.js").ReiwaConfig, "NEIX_CONNECT_ENABLED" | "NEIX_CONNECT_ISSUER" |
    "NEIX_CONNECT_REDIRECTS" | "REZEIS_INTERNAL_SHARED_SECRET">, publicUrl: string | null,
): NeixStand | null {
  if (config.NEIX_CONNECT_ENABLED !== "true") return null;
  const issuer = config.NEIX_CONNECT_ISSUER;
  const trusted = (value: string) => URL.canParse(value) && value.startsWith("https://") && new URL(value).origin === value;
  const httpsRedirects = config.NEIX_CONNECT_REDIRECTS?.split(",").map((s) => s.trim()).filter(Boolean) ?? [];
  if (!publicUrl || !issuer || !trusted(publicUrl) || !trusted(issuer) ||
      (config.REZEIS_INTERNAL_SHARED_SECRET?.length ?? 0) < 32 || httpsRedirects.some((target) => {
        if (!URL.canParse(target)) return true;
        const url = new URL(target);
        return url.protocol !== "https:" || !!(url.username || url.password || url.search || url.hash);
      })) throw new Error("NEIX Connect requires HTTPS origins and signed internal HTTP");
  return { cabinetOrigin: publicUrl, issuer, loopbackPath: "/connect/return", httpsRedirects };
}

const opaque = z.string().min(22).max(512).regex(/^[A-Za-z0-9_-]+$/);
const attempt = z.strictObject({ attemptId: opaque });
const id = z.string().min(1).max(128);
const code = z.string().regex(/^[0-9]{6}$/);
const selection = z.strictObject({
  attemptId: opaque, comparisonCode: code, csrf: z.string().regex(/^[a-f0-9]{64}$/),
  subscriptionIds: z.union([id, z.array(id).min(1).max(100)]).transform((v) => typeof v === "string" ? [v] : v),
  approved: z.literal("yes"),
});
const preview = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("pending"), comparisonCode: code, installationLabel: z.string().max(64).optional(),
    expiresAt: z.string().datetime({ offset: true }),
    subscriptions: z.array(z.strictObject({ id, name: z.string(), expiresAt: z.string().datetime().nullable() })),
  }),
  z.strictObject({ status: z.literal("active") }),
  z.strictObject({ status: z.literal("confirmed") }),
  z.strictObject({ status: z.literal("revoked") }),
]);
const redirect = z.strictObject({ status: z.literal("redirect"), location: z.string().max(5000) });

function allowedCallback(location: string, stand: NeixStand) {
  const url = new URL(location);
  const params = url.searchParams;
  if (url.username || url.password || url.hash || params.size !== 3 ||
      params.get("issuer") !== stand.issuer || !opaque.safeParse(params.get("code")).success ||
      !opaque.safeParse(params.get("state")).success) return false;
  url.search = "";
  return (url.protocol === "https:" && stand.httpsRedirects.includes(url.href)) ||
    (url.origin === "http://127.0.0.1:" + url.port && Number(url.port) > 0 && url.pathname === stand.loopbackPath);
}

export function escapeHtml(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function page(res: Response, ru: boolean, status: number, content: string) {
  res.status(status).type("html").send(`<!doctype html><html lang="${ru ? "ru" : "en"}"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>NEIX Connect</title><style>
:root{color-scheme:light dark;font:1rem/1.5 system-ui}main{max-width:28rem;margin:5vh auto;padding:1rem;overflow-wrap:anywhere}
h1{font-size:1.5rem}strong{font-size:2rem;letter-spacing:.15em;font-variant-numeric:tabular-nums}
label,button{display:block;padding:.75rem}fieldset,button{border:1px solid;border-radius:var(--radius-card,1rem)}
button{cursor:pointer;background:var(--brand-primary,Highlight);color:var(--brand-primary-fg,HighlightText);font:inherit;width:100%}
</style></head><body><main><h1>NEIX Connect</h1>${content}</main></body></html>`);
}

/** Native-start is opened in the system browser. No scripts, external resources or token storage. */
export function createNeixAuthorizeRouter(
  admin: { user: Pick<AdminClient["user"], "neixConnectAttempt">; webAuth: Pick<AdminClient["webAuth"], "sessionsState"> },
  stand: NeixStand,
) {
  const router = Router();
  const confirmPath = "/api/v1/neix-connect/confirm";
  const authorizePath = "/connect/authorize";
  const flow: import("express").RequestHandler = async (req, res) => {
    // no-referrer on the form itself makes browsers send Origin: null on POST.
    // Send only the origin to our endpoint and suppress it entirely on the callback.
    res.set({
      "Cache-Control": "private, no-store", "Referrer-Policy": req.method === "GET" ? "origin" : "no-referrer",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
    });
    const ru = req.acceptsLanguages("ru", "en") !== "en";
    const t = (russian: string, english: string) => ru ? russian : english;
    const fail = (status: number) => page(res, ru, status, status === 401
      ? t('Войдите в <a href="/sign-in" target="_blank" rel="noreferrer">кабинет</a> и обновите страницу.',
          'Sign in to your <a href="/sign-in" target="_blank" rel="noreferrer">account</a> and reload this page.')
      : t("Не удалось проверить привязку. Вернитесь в NEIX и начните заново.",
          "We could not verify the link. Return to NEIX and start again."));
    const session = req.webSession;
    const sessionId = req.webSessionId;
    if (!session?.userId || !sessionId) return fail(401);
    const submit = req.method === "POST";
    if (submit && (req.get("origin") !== stand.cabinetOrigin || !req.is("application/x-www-form-urlencoded"))) {
      return fail(403);
    }
    const form = submit ? selection.safeParse(req.body) : null;
    const input = form ?? attempt.safeParse(req.query);
    if (!input.success) {
      if (submit && req.body && !req.body.subscriptionIds) {
        return page(res, ru, 400, t("Вернитесь назад и выберите хотя бы одну подписку.",
          "Go back and select at least one subscription."));
      }
      return fail(400);
    }
    const { attemptId } = input.data;
    const digest = (purpose: string) => createHmac("sha256", sessionId).update("neix-v1:" + purpose).digest("hex");
    const context = { userId: session.userId, sessionRef: digest("session"), attemptId };
    const csrf = (value: string) => digest("approve:" + attemptId + ":" + value);
    try {
      const current = await askSessionState(admin.webAuth, session.userId);
      if (current.kind !== "answered") return fail(503);
      if (isSignedOutBy(session, current.state)) return fail(401);
      if (form?.success) {
        const { comparisonCode, subscriptionIds, csrf: token } = form.data;
        if (!timingSafeEqual(Buffer.from(csrf(comparisonCode)), Buffer.from(token)) ||
            new Set(subscriptionIds).size !== subscriptionIds.length) return fail(403);
        const result = redirect.parse(await admin.user.neixConnectAttempt({
          ...context, action: "confirm", approved: true, comparisonCode, subscriptionIds,
        }));
        if (!allowedCallback(result.location, stand)) return fail(502);
        res.status(303).location(result.location).end();
        return;
      }

      const view = preview.parse(await admin.user.neixConnectAttempt({ ...context, action: "inspect" }));
      if (view.status === "active") return page(res, ru, 200, t("Устройство подключено.", "Device linked."));
      if (view.status === "revoked") return page(res, ru, 200, t("Привязка отозвана.", "Device unlinked."));
      if (view.status === "confirmed") return page(res, ru, 200,
        t("Ожидаем активации в NEIX.", "Waiting for activation in NEIX.") +
        ` <a href="${authorizePath}?attemptId=${attemptId}">${t("Проверить", "Check status")}</a>`);
      if (!view.subscriptions.length) return page(res, ru, 200, t("Нет активных подписок.", "No active subscriptions."));
      const date = (iso: string) => new Date(iso).toLocaleString(ru ? "ru-RU" : "en-GB", { timeZone: "UTC" }) + " UTC";
      const choices = view.subscriptions.map((sub, index) =>
        `<label><input type="checkbox" name="subscriptionIds" value="${escapeHtml(sub.id)}">
          #${index + 1} <bdi>${escapeHtml(sub.name)}</bdi> ${sub.expiresAt ? date(sub.expiresAt) : ""}</label>`).join("");
      const label = view.installationLabel ? `<p>${t("Имя из приложения", "App-provided name")} · <bdi>${escapeHtml(view.installationLabel)}</bdi></p>` : "";
      page(res, ru, 200, `${label}<p>${t("Сравните код с кодом в NEIX. Если они разные, закройте страницу.",
        "Compare this code with NEIX. Close this page if the codes differ.")}</p>
        <strong>${view.comparisonCode}</strong><p>${t("Действует до", "Valid until")} ${date(view.expiresAt)}</p>
        <form method="post" action="${confirmPath}">
        <input type="hidden" name="attemptId" value="${attemptId}">
        <input type="hidden" name="comparisonCode" value="${view.comparisonCode}">
        <input type="hidden" name="csrf" value="${csrf(view.comparisonCode)}">
        <fieldset><legend>${view.subscriptions.length > 100
          ? t("Выберите от 1 до 100 подписок", "Select 1 to 100 subscriptions")
          : t("Выберите подписки", "Choose subscriptions")}</legend>${choices}</fieldset>
        <label><input type="checkbox" name="approved" value="yes" required>
        ${t("Коды совпадают. Разрешаю уведомления, продление и переход в кабинет для выбранных подписок.",
          "The codes match. Allow notifications, renewals and cabinet access for the selected subscriptions.")}</label>
        <button>${t("Подтвердить и вернуться в NEIX", "Confirm and return to NEIX")}</button></form>`);
    } catch (error) {
      const { status } = describeUpstreamError(error);
      return fail(status && [403, 404, 409, 410, 429].includes(status) ? status : 503);
    }
  };
  router.get(authorizePath, flow);
  // A registered /connect is also the landing URL. Only a native-start carries an attempt.
  router.get("/connect", (req, res, next) => "attemptId" in req.query ? flow(req, res, next) : next());
  router.post(confirmPath, urlencoded({ extended: false, limit: "20kb", parameterLimit: 104 }), flow);
  return router;
}
