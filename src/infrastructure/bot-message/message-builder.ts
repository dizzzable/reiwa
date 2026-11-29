/**
 * Bot message builder.
 *
 * Builds the per-subscription mini-profile summary appended to the bot's
 * greeting on `/start` and the `menu:main` callback. Every user-facing
 * string flows through `TranslatorPort.t(...)` — there are no hardcoded
 * literals in this module, so operators can edit copy via the admin
 * `BotText` editor without redeploying.
 */
import type {
  BotEmojiMap,
  Subscription,
  SubscriptionPart,
  TgCustomEmojiEntity,
} from "../bot-config/types.js";
import {
  joinLines,
  lineWithEmoji,
  resolvePlaceholders,
  resolveUnicode,
  applyCustomEmojiTokens,
  stripCustomEmojiEntities,
} from "../bot-config/emoji-utils.js";
import type { TranslatorPort } from "../../application/ports/translator.port.js";
import type { SupportedLocale } from "../../core/enums/locale.enum.js";

// ── Types ─────────────────────────────────────────────────────────────────────

export interface ProfileSummaryParams {
  firstName: string;
  subscriptions: readonly Subscription[];
  welcomeTemplate: string;
  botEmojis?: BotEmojiMap | null;
  /**
   * Operator custom-emoji library (`:slug:` → id/fallback). When present,
   * `:slug:` tokens in the welcome copy render as the fallback glyph plus a
   * premium custom-emoji entity (when an id is configured).
   */
  customEmojis?: Record<string, { id: string | null; fallback: string | null }> | null;
  /** When false, `custom_emoji` entities are stripped (non-premium owner). */
  ownerHasPremium?: boolean;
  translator: TranslatorPort;
  lang: SupportedLocale;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

const TRAFFIC_BAR_SEGMENTS = 14;

/**
 * Format an ISO date in the user's locale (DD.MM.YYYY for ru, MM/DD/YYYY
 * for en) with a translator-driven "not available" fallback. Locale list
 * is intentionally narrow — only the locales the bot actually ships with.
 */
function formatDate(
  iso: string | undefined | null,
  translator: TranslatorPort,
  lang: SupportedLocale,
): string {
  if (!iso) return translator.t("common.not_available", lang);
  try {
    const intlLocale = lang === "en" ? "en-US" : "ru-RU";
    return new Date(iso).toLocaleDateString(intlLocale);
  } catch {
    return iso;
  }
}

/** Format a GB amount with two decimals, e.g. 0 → "0.00". */
function formatGb(gb: number): string {
  return (Number.isFinite(gb) ? gb : 0).toFixed(2);
}

/**
 * How far a traffic limit is used: the amount, its share of the limit and the
 * bar drawn from that share. One place, so the line of an ordinary
 * subscription and the line of each part of a plan of two parts count alike.
 */
function trafficUsage(
  limit: number,
  usedGb: number | null | undefined,
): { used: number; pct: number; bar: string } {
  const used = Math.max(0, usedGb ?? 0);
  const ratio = limit > 0 ? used / limit : 0;
  const pct = Math.min(100, Math.max(0, ratio * 100));
  const filled = Math.min(
    TRAFFIC_BAR_SEGMENTS,
    Math.max(0, Math.round((pct / 100) * TRAFFIC_BAR_SEGMENTS)),
  );
  return { used, pct, bar: "█".repeat(filled) + "░".repeat(TRAFFIC_BAR_SEGMENTS - filled) };
}

/**
 * `lineWithEmoji` for a line of operator copy: its `{{KEY}}` slots resolved
 * too, each with its entity.
 *
 * «Тексты бота» overrides every `profile.*` key, and its emoji picker writes
 * `{{KEY}}` slots into them. The `:slug:` pass at the end runs over the whole
 * message, but the slot pass ran over the welcome template only, so a slot in
 * a line reached the greeting as `{{GIFT}}`. The line's icon and its separator
 * lead the line, so every slot moves right by them and the icon's own entity
 * at 0 stays where it is.
 */
function copyLine(
  key: string,
  text: string,
  botEmojis: BotEmojiMap | null | undefined,
): { text: string; entities: TgCustomEmojiEntity[] } {
  const slots = resolvePlaceholders(text, botEmojis, 0);
  const line = lineWithEmoji(key, slots.text, botEmojis);
  const shift = line.text.length - slots.text.length;
  return {
    text: line.text,
    entities: [...line.entities, ...slots.entities.map((e) => ({ ...e, offset: e.offset + shift }))],
  };
}

/**
 * Build the per-subscription traffic line:
 *   "📈 Трафик — 🟢 ░░░░░░░░░░░░░░ 0% (0.00 / 10.00 GB)"
 * The leading 📈 is a (premium-capable) entity; the activity dot (🟢/🟠/🔴)
 * is plain unicode reflecting how close usage is to the plan limit.
 */
function buildTrafficLine(
  sub: Subscription,
  botEmojis: BotEmojiMap | null | undefined,
  translator: TranslatorPort,
  lang: SupportedLocale,
): { text: string; entities: TgCustomEmojiEntity[] } {
  const label = translator.t("profile.traffic", lang);
  const limit = sub.trafficLimit;

  // Unlimited plan — no meaningful bar, just mark it unlimited.
  if (limit == null) {
    const okDot = resolveUnicode("TRAFFIC_OK", botEmojis);
    return copyLine(
      "SUB_TRAFFIC",
      `${label} — ${okDot} ${translator.t("profile.unlimited", lang)}`,
      botEmojis,
    );
  }

  const { used, pct, bar } = trafficUsage(limit, sub.trafficUsed);

  const activityKey =
    pct >= 100 || sub.status === "LIMITED"
      ? "TRAFFIC_FULL"
      : pct >= 80
        ? "TRAFFIC_WARN"
        : "TRAFFIC_OK";
  const dot = resolveUnicode(activityKey, botEmojis);

  const text = `${label} — ${dot} ${bar} ${Math.round(pct)}% (${formatGb(used)} / ${formatGb(limit)} GB)`;
  return copyLine("SUB_TRAFFIC", text, botEmojis);
}

/**
 * One part of a subscription issued from a plan of two parts, or `null`.
 *
 * `getAll` reaches the bot as the panel sent it, unchecked, and this is the
 * only place that reads `parts`: an entry that is not an object with this key
 * and a caption is no part, so the subscription keeps its single line rather
 * than `/start` failing on it.
 */
function partOf(sub: Subscription, key: SubscriptionPart["key"]): SubscriptionPart | null {
  const parts: readonly unknown[] = Array.isArray(sub.parts) ? sub.parts : [];
  for (const part of parts) {
    if (typeof part !== "object" || part === null) continue;
    const candidate = part as Partial<SubscriptionPart>;
    if (candidate.key === key && typeof candidate.label === "string") return part as SubscriptionPart;
  }
  return null;
}

/**
 * The traffic line of one part of a plan of two parts:
 *   "📈 Обычные — 🟢 Безлимит"
 *   "🛡 Обход — 🟠 ███████████░░░ 82% (41.00 / 50.00 GB)"
 * The same line as an ordinary subscription's, with the plan's caption for
 * the part where «Трафик» stands, and the dot counted from this part alone:
 * 🔴 once the panel calls the part spent or its limit is reached, 🟠 from 80%.
 *
 * The icon (`iconKey`) and the dot are both premium-capable: each is the
 * operator's custom emoji when its key has one, the unicode glyph otherwise.
 */
function buildPartTrafficLine(
  iconKey: string,
  part: SubscriptionPart,
  botEmojis: BotEmojiMap | null | undefined,
  translator: TranslatorPort,
  lang: SupportedLocale,
): { text: string; entities: TgCustomEmojiEntity[] } {
  // The caption is the operator's own words from the plan, not a «Тексты
  // бота» key with an emoji picker: it is printed as typed — a `{{…}}` in it
  // is text, not a slot — and kept to the one line the mini-profile gives it.
  // A blank one falls back to «Трафик», so the line never opens with a dash.
  const caption = part.label.replace(/\s+/g, " ").trim();
  const head =
    caption.length > 0
      ? lineWithEmoji(iconKey, caption, botEmojis)
      : copyLine(iconKey, translator.t("profile.traffic", lang), botEmojis);

  // The dot goes in as a `{{KEY}}` slot, which is what gives it its entity;
  // `profile.unlimited` is operator copy and may hold slots of its own. Both
  // start where the head ends, counted in UTF-16 units like every offset here.
  const finish = (
    dotKey: string,
    amount: string,
  ): { text: string; entities: TgCustomEmojiEntity[] } => {
    const tail = resolvePlaceholders(` — {{${dotKey}}} ${amount}`, botEmojis, head.text.length);
    return { text: head.text + tail.text, entities: [...head.entities, ...tail.entities] };
  };

  const spent = part.limited === true;
  const limit = part.trafficLimit;

  // Unlimited part — no meaningful bar, just mark it unlimited.
  if (limit == null) {
    return finish(spent ? "TRAFFIC_FULL" : "TRAFFIC_OK", translator.t("profile.unlimited", lang));
  }

  const { used, pct, bar } = trafficUsage(limit, part.trafficUsed);
  const dotKey = spent || pct >= 100 ? "TRAFFIC_FULL" : pct >= 80 ? "TRAFFIC_WARN" : "TRAFFIC_OK";
  return finish(dotKey, `${bar} ${Math.round(pct)}% (${formatGb(used)} / ${formatGb(limit)} GB)`);
}

/**
 * The traffic of one subscription: a line per part for a plan of two parts —
 * the first under SUB_TRAFFIC, the second under its own SUB_TRAFFIC_2 — and
 * the single line for any other.
 */
function buildTrafficLines(
  sub: Subscription,
  botEmojis: BotEmojiMap | null | undefined,
  translator: TranslatorPort,
  lang: SupportedLocale,
): Array<{ text: string; entities: TgCustomEmojiEntity[] }> {
  const primary = partOf(sub, "primary");
  const secondary = partOf(sub, "secondary");
  if (primary === null || secondary === null) {
    return [buildTrafficLine(sub, botEmojis, translator, lang)];
  }
  return [
    buildPartTrafficLine("SUB_TRAFFIC", primary, botEmojis, translator, lang),
    buildPartTrafficLine("SUB_TRAFFIC_2", secondary, botEmojis, translator, lang),
  ];
}

// ── buildProfileSummary ───────────────────────────────────────────────────────

/**
 * Greeting + a compact per-subscription mini-profile, one block per
 * subscription the user owns:
 *
 *   👤 <profile name>
 *   📱 Устройств: 1 доступно
 *   📈 Трафик — 🟢 ░░░░░░░░░░░░░░ 0% (0.00 / 10.00 GB)
 *   📅 До: 31.12.2026
 *
 * A subscription issued from a plan of two parts has two traffic lines in
 * place of the one, a line per part under the plan's captions:
 *
 *   📈 Обычные — 🟢 Безлимит
 *   🛡 Обход — 🟠 ███████████░░░ 82% (41.00 / 50.00 GB)
 *
 * The leading icons render as Telegram Premium custom emoji when the
 * bot owner has Premium (baked-in ids, operator-overridable), degrading to
 * unicode otherwise. Falls back to the welcome text alone when the user has
 * no subscriptions. Every label is operator-editable through the admin
 * `BotText` keys (`profile.*`, `common.not_available`).
 */
export function buildProfileSummary(params: ProfileSummaryParams): {
  text: string;
  entities: TgCustomEmojiEntity[];
} {
  const { firstName, subscriptions, welcomeTemplate, botEmojis, customEmojis, ownerHasPremium, translator, lang } =
    params;

  // Non-premium owners can't send custom_emoji entities — strip them so the
  // message still delivers (fallback glyphs remain inline as text).
  const finalize = (r: { text: string; entities: TgCustomEmojiEntity[] }): { text: string; entities: TgCustomEmojiEntity[] } =>
    ownerHasPremium === false ? { text: r.text, entities: stripCustomEmojiEntities(r.entities) } : r;

  const withName = welcomeTemplate.replace(/\{\{firstName\}\}/g, firstName);
  const welcomePart = resolvePlaceholders(withName, botEmojis, 0);

  const visible = subscriptions.filter((s) => s.status !== "DELETED");
  if (visible.length === 0) {
    return finalize(applyCustomEmojiTokens(welcomePart.text, welcomePart.entities, customEmojis));
  }

  const lines: Array<{ text: string; entities: TgCustomEmojiEntity[] }> = [
    { text: welcomePart.text, entities: welcomePart.entities },
  ];

  for (const sub of visible) {
    lines.push({ text: "", entities: [] }); // blank separator before each block

    const profileName =
      sub.profileName?.trim() ||
      sub.plan?.name ||
      translator.t("profile.subscription", lang);
    lines.push(copyLine("SUB_PROFILE", profileName, botEmojis));

    const devicesText =
      sub.deviceLimit != null
        ? translator.t("profile.devices", lang, { count: sub.deviceLimit })
        : translator.t("profile.devices_unlimited", lang);
    lines.push(copyLine("SUB_DEVICES", devicesText, botEmojis));

    lines.push(...buildTrafficLines(sub, botEmojis, translator, lang));

    const until = formatDate(sub.expiresAt ?? sub.expireAt, translator, lang);
    lines.push(
      copyLine(
        "SUB_EXPIRY",
        `${translator.t("profile.until", lang)}: ${until}`,
        botEmojis,
      ),
    );
  }

  const joined = joinLines(lines);
  return finalize(applyCustomEmojiTokens(joined.text, joined.entities, customEmojis));
}
