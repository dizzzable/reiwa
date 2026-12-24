import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { Response } from "express";
import { escapeHtml as esc } from "./neix-authorize.js";

const secureUrl = z.string().max(8192).refine((value) => {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return url.protocol === "https:" && !url.username && !url.password;
});
const method = z.string().regex(/^[A-Z_]{1,48}$/);
const fields = { days: z.coerce.number().int().positive().max(36500), gateway: method };
const terms = { ...fields, amount: z.string().min(1).max(40), currency: z.string().max(10), planId: z.string().max(128) };
const csrf = z.string().regex(/^[0-9a-f]{64}$/);
export const commandForm = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("quote"), csrf, ...fields }),
  z.strictObject({ kind: z.literal("checkout"), csrf, ...terms }),
  z.strictObject({ kind: z.literal("logout"), csrf }),
  z.strictObject({ kind: z.literal("disconnect"), csrf, approved: z.literal("yes") }),
]);
const view = z.strictObject({
  action: z.enum(["renew", "cabinet"]), expiresAt: z.string().datetime().nullable(),
  planName: z.string().max(100).nullable().optional(), deviceLimit: z.number().int().optional(),
  supportUrl: secureUrl.nullable().optional(),
  renewal: z.strictObject({
    days: z.array(z.number().int().positive()),
    gateways: z.array(z.strictObject({ type: method, name: z.string() })),
  }).nullable().optional(),
});
const reply = z.union([
  view,
  z.strictObject({ quote: z.strictObject({ ...terms, name: z.string() }) }),
  z.strictObject({ checkoutUrl: secureUrl }),
  z.strictObject({ closed: z.literal(true), pending: z.boolean().optional() }),
]);
function signature(session: string, kind: string, params: Record<string, string | number>) {
  const values = Object.entries(params).sort(([a],[b]) => a.localeCompare(b));
  return createHmac("sha256", session).update(JSON.stringify(["neix-connect", kind, values])).digest("hex");
}
export function verifiedCommand(raw: unknown, session: string) {
  const parsed = commandForm.safeParse(raw);
  if (!parsed.success) return null;
  const { csrf: received, ...data } = parsed.data;
  const { kind, ...params } = data;
  const expected = signature(session, kind, kind === "checkout" ? params : {});
  if (!timingSafeEqual(Buffer.from(received), Buffer.from(expected))) return null;
  return data.kind === "disconnect" ? { kind: data.kind } : data;
}

export function cabinetHeaders(res: Response, form = true) {
  res.set({ "Cache-Control": "no-store", "Referrer-Policy": form ? "origin" : "no-referrer",
    "X-Frame-Options": "DENY", "Content-Security-Policy":
      "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" });
}

export function cabinetPage(res: Response, ru: boolean, session: string, raw: unknown) {
  const result = reply.parse(raw);
  const t = (russian: string, english: string) => ru ? russian : english;
  const form = (kind: string, caption: string, content = "", params: Record<string, string | number> = {}) => {
    const hidden = { ...params, kind, csrf: signature(session, kind, params) };
    return `<form method="post" action="/connect/v1/action">
      ${Object.entries(hidden).map(([k,v]) => `<input type="hidden" name="${k}" value="${esc(String(v))}">`).join("")}
      ${content}<button>${caption}</button></form>`;
  };
  const link = (url: string, label: string) => `<a href="${esc(url)}" rel="noreferrer noopener">${label}</a>`;
  const back = link("/connect", t("К подписке", "Back to subscription"));
  let title: string;
  let body: string;
  if ("closed" in result) {
    title = t("Сеанс завершён", "Session closed");
    body = result.pending ? t("Запрос на отключение сохранён.", "Disconnection request saved.") :
      t("Можно вернуться в NEIX.", "You can return to NEIX.");
  } else if ("checkoutUrl" in result) {
    title = t("Счёт готов", "Invoice ready");
    body = `<p>${t("Проверьте сумму на странице оплаты.", "Confirm the total on the payment page.")}</p>` +
      link(result.checkoutUrl, t("Перейти к оплате", "Continue to payment")) + back;
  } else if ("quote" in result) {
    const { name, ...quote } = result.quote;
    title = t("Проверьте продление", "Review renewal");
    body = `<h2><bdi>${esc(name)}</bdi></h2><p>${t("Срок в днях", "Days")} · ${quote.days}</p>
      <p>${esc(quote.gateway)}</p><strong>${esc(quote.amount)} ${esc(quote.currency)}</strong>
      <p>${t("Разовая оплата без автопродления.", "One-time payment with no automatic renewal.")}</p>` +
      form("checkout", t("Создать счёт", "Create invoice"), "", quote) + back;
  } else {
    title = result.action === "renew" ? t("Продление подписки", "Subscription renewal") : t("Моя подписка", "My subscription");
    const date = result.expiresAt ? new Date(result.expiresAt).toLocaleString(ru ? "ru-RU" : "en-GB",
      { timeZone: "UTC", dateStyle: "long", timeStyle: "short" }) + " UTC" : "";
    body = `<section><h2><bdi>${esc(result.planName ?? t("Подписка", "Subscription"))}</bdi></h2>
      <p>${date ? t("Действует до ", "Valid until ") + date : t("Без срока окончания", "No expiry date")}</p>
      ${result.deviceLimit && result.deviceLimit > 0 ? `<p>${t("Лимит устройств", "Device limit")} · ${result.deviceLimit}</p>` : ""}</section>`;
    if (result.action === "renew") {
      const offer = result.renewal;
      body += offer ? form("quote", t("Узнать стоимость", "Review price"),
        `<label>${t("Срок в днях", "Days")}<select name="days">${offer.days.map(d => `<option>${d}</option>`).join("")}</select></label>
         <label>${t("Способ оплаты", "Payment method")}<select name="gateway">${offer.gateways.map(g =>
          `<option value="${esc(g.type)}">${esc(g.name)}</option>`).join("")}</select></label>`)
        : `<p>${t("Для продления откройте обычный кабинет.", "Open the regular cabinet to renew.")}</p>`;
    }
    if (result.supportUrl) body += link(result.supportUrl, t("Связаться с поддержкой", "Contact support"));
    body += form("logout", t("Завершить сеанс", "End session")) +
      `<details><summary>${t("Отключить устройство", "Disconnect device")}</summary>` +
      form("disconnect", t("Отключить", "Disconnect"),
        `<label><input type="checkbox" name="approved" value="yes" required>
        ${t("Отозвать доступ этого устройства ко всем привязанным подпискам.",
          "Remove this device’s access to all linked subscriptions.")}</label>`) + "</details>";
  }
  res.type("html").send(`<!doctype html><html lang="${ru ? "ru" : "en"}"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><style>
    :root{color-scheme:light dark;font:1rem/1.5 system-ui}*{box-sizing:border-box}
    main{max-width:29rem;margin:4vh auto;padding:1rem;overflow-wrap:anywhere}
    h1{font-size:1.55rem}h2{font-size:1.16rem;margin:0}strong{font-size:1.75rem}
    section,details{padding:1rem;border:1px solid var(--color-border-soft,GrayText);border-radius:var(--radius-card,1rem)}
    p{margin:.5rem 0}label,a,summary{display:block;padding:.6rem 0}a,summary,button{cursor:pointer}
    button,select{width:100%;padding:.75rem;font:inherit;border:1px solid;border-radius:var(--radius-pill,.8rem);margin:.4rem 0}
    button{color:var(--brand-primary-fg,HighlightText);background:var(--brand-primary,Highlight)}
    form{margin:1rem 0}input{width:1.1rem;height:1.1rem}</style></head>
    <body><main><small>NEIX Connect</small><h1>${title}</h1>${body}</main></body></html>`);
}
