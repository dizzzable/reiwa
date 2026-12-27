/**
 * notification-presenter
 * ───────────────────────
 * The rezeis edge returns notification events as `{ type, payload, readAt }`.
 * The human-readable title/body are derived (and localized) here so the
 * cabinet feed and the Activity page render consistent text for every
 * notification type — including broadcasts, whose body lives in
 * `payload.text` (and may contain Telegram-style HTML that we strip for the
 * plain-text feed).
 */
import type { TFunction } from "i18next";

import type {
  NotificationLinkButton,
  NotificationMedia,
  PresentedNotification,
  UserNotification,
} from "@/types/api";

/** Strip simple HTML tags + collapse whitespace for plain-text feed display. */
function stripHtml(input: string): string {
  return input
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function readString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

export function presentNotification(
  n: UserNotification,
  t: TFunction,
): PresentedNotification {
  const payload = (n.payload ?? {}) as Record<string, unknown>;
  const rawBody =
    readString(payload.text) ??
    readString(payload.message) ??
    readString(payload.body) ??
    "";
  const body = stripHtml(rawBody);

  let title: string;
  let resolvedBody = body;
  switch (n.type) {
    case "broadcast":
      // Operator-set broadcast title when present, else a generic label.
      title = readString(payload.title) ?? t("notifications.types.broadcast");
      break;
    case "ADMIN_MESSAGE":
      title = readString(payload.title) ?? t("notifications.types.adminMessage");
      break;
    case "support_reply":
      // Support replies carry a localized title + body in the payload (set by
      // rezeis). Fall back to a synthesized line from the ticket subject so the
      // feed never shows a blank row.
      title = readString(payload.title) ?? t("notifications.types.supportReply");
      resolvedBody =
        body ||
        t("notifications.supportReplyBody", {
          subject: readString(payload.subject) ?? "",
        });
      break;
    case "expires_in_3_days":
    case "expires_in_1_days":
      // Expiry reminders carry no `text` — synthesise a friendly title/body
      // from the payload (`daysLeft`, `planName`) so the cabinet feed reads
      // like a real notification instead of a blank "generic" row.
      title = t("notifications.types.expiry");
      resolvedBody = body || presentExpiryBody(payload, t);
      break;
    case "subscription_limited":
    case "limited":
      title = readString(payload.title) ?? t("notifications.limitTitle");
      resolvedBody = body || t(payload.expiresAt === null ? "notifications.limitLifetime" : "notifications.limitBody");
      break;
    default:
      if (/^expired(?:_\d+_days?_ago)?$/i.test(n.type)) {
        const name = readString(payload.planName) ?? readString(payload.plan);
        title = readString(payload.title) ?? t("notifications.endedTitle");
        resolvedBody = body || t("notifications.endedBody", { plan: name ? "«" + name + "» " : "" });
        break;
      }
      // Subscription-expiry aliases + everything else.
      if (n.type.toLowerCase().includes("expir")) {
        title = t("notifications.types.expiry");
        resolvedBody = body || presentExpiryBody(payload, t);
      } else {
        // Prefer an explicit payload title, else a generic label.
        title = readString(payload.title) ?? t("notifications.types.generic");
      }
      break;
  }

  const media = readNotificationMedia(payload);
  const buttons = readNotificationButtons(payload);
  return {
    id: n.id,
    type: n.type,
    title,
    body: resolvedBody,
    isRead: n.readAt != null,
    createdAt: n.createdAt,
    ...(media !== null ? { media } : {}),
    ...(buttons.length > 0 ? { buttons } : {}),
  };
}

/** The panel's upload copy, exactly as it names it: one safe file name, no traversal. */
const BROADCAST_UPLOAD_PATH = /^\/uploads\/broadcast\/[A-Za-z0-9][A-Za-z0-9._-]{0,254}$/;

function isHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.username === "" && url.password === "";
  } catch {
    return false;
  }
}

/**
 * A broadcast's picture or clip (panel C3), or `null`. The address lands in a
 * `src`, so only the panel's own upload path (this cabinet relays it,
 * `/uploads/broadcast/:file`) and an https URL are accepted — never
 * `javascript:`, `data:` or a protocol-relative host.
 */
export function readNotificationMedia(payload: Record<string, unknown>): NotificationMedia | null {
  const raw = payload.media;
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const { url, kind } = raw as Record<string, unknown>;
  if (typeof url !== "string") return null;
  if (kind !== "image" && kind !== "video" && kind !== "animation") return null;
  const safe = (BROADCAST_UPLOAD_PATH.test(url) && !url.includes("..")) || isHttpsUrl(url);
  return safe ? { url, kind } : null;
}

/**
 * A broadcast's link buttons (panel C3): an https URL, or a path inside the
 * cabinet (`/promo?code=…`). Anything else is dropped — the panel already
 * leaves Telegram's callback buttons out.
 */
export function readNotificationButtons(payload: Record<string, unknown>): NotificationLinkButton[] {
  const raw = payload.buttons;
  if (!Array.isArray(raw)) return [];
  const buttons: NotificationLinkButton[] = [];
  for (const item of raw) {
    if (item === null || typeof item !== "object") continue;
    const { label, url } = item as Record<string, unknown>;
    if (typeof label !== "string" || label.trim().length === 0 || typeof url !== "string") continue;
    const internal = url.startsWith("/") && !url.startsWith("//") && !url.includes("\\");
    if (internal || isHttpsUrl(url)) buttons.push({ label: label.trim(), url });
  }
  return buttons.slice(0, 6);
}

/**
 * Build a localized expiry-reminder body from the notification payload.
 *
 * The reminders hours before the end (Rezeis Admin 0.9.7.76+) carry
 * `hoursLeft` and no `daysLeft`; a panel that sent `daysLeft: 0` for them
 * would have read «истекает через 0 дней».
 */
export function presentExpiryBody(payload: Record<string, unknown>, t: TFunction): string {
  const planName = readString(payload.planName) ?? readString(payload.plan);
  const plan = planName ? `«${planName}» ` : "";
  if (typeof payload.hoursLeft === "number" && Number.isFinite(payload.hoursLeft) && payload.hoursLeft > 0) {
    return t("notifications.expiryHoursBody", { count: Math.round(payload.hoursLeft), plan });
  }
  const days =
    typeof payload.daysLeft === "number" && Number.isFinite(payload.daysLeft)
      ? Math.max(0, Math.round(payload.daysLeft))
      : null;
  return days != null && days > 0
    ? t("notifications.expiryBody", { count: days, plan })
    : t("notifications.expiryBodyGeneric", { plan });
}
