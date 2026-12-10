/**
 * resolveRenewButton
 * ──────────────────
 * Pure builder for the «Продлить» button the bot puts at the top of the main
 * menu for a customer who already has a subscription.
 *
 * The bot screen had no door to renewal: the main menu is the operator's five
 * buttons (crown/jv none leads to `/renew`), and «Продлить» lived only in the
 * notification templates — a customer whose push never arrived had to find the
 * cabinet and the renewal page there themselves (completeness `cabinet-bot` D3).
 *
 * Shown iff the customer has at least one subscription (active or expired — an
 * expired subscription is exactly the one to renew), and only when a target is
 * usable: the Mini App's `/renew` page, else the cabinet's own `/renew` with the
 * magic-link token. No network / grammy coupling — easy to unit-test.
 *
 * ── Editable like every other button (owner's rule, 10.12.2026) ─────────────
 *
 * Caption, premium icon, colour and «show it at all» are the operator's, not
 * this file's: the caption is `menu.btn_renew` («Тексты бота»), the icon is the
 * `bot.sysbtn_icon.renew` slot (`renderSystemButton`), the colour is
 * `bot.sysbtn_style.renew` and the switch is `bot.feature.renew_button`. Only
 * WHAT the button does stays here — the bot owns the destination, because a
 * renewal door that opened something else would not be a renewal door.
 */
import type { BotConfig, BotEmojiMap } from '../../infrastructure/bot-config/types.js';
import { renderSystemButton, resolvePremiumId, resolveUnicode } from '../../infrastructure/bot-config/emoji-utils.js';
import type { TranslatorPort } from '../../application/ports/translator.port.js';
import type { SupportedLocale } from '../../core/enums/locale.enum.js';
import type { RenewButtonSpec } from './main-keyboard.js';

/** The Mini App / cabinet page the button opens: multi-subscription renewal. */
export const RENEW_PAGE_PATH = '/renew';

/**
 * The system-button id the operator's per-button settings are stored under:
 * `bot.sysbtn_icon.renew`, `bot.sysbtn_style.renew`. The same key the map's
 * card writes (`system-screens.ts` → `menu-renew`), so the two cannot drift.
 */
export const RENEW_BUTTON_KEY = 'renew';

export interface ResolveRenewButtonInputs {
  /** At least one subscription on the account — the reason the door exists. */
  readonly hasSubscription: boolean;
  /** Mini App base address; `/renew` is put on it. */
  readonly miniAppUrl: string | null;
  /** Magic-link cabinet address for `/renew` (already `?signin=` stamped). */
  readonly cabinetUrl: string | null;
  readonly botEmojis: BotEmojiMap | null | undefined;
  /** The operator's pack emoji, for `:slug:` tokens in the label. */
  readonly customEmojis?: BotConfig['customEmojis'] | null;
  readonly ownerHasPremium?: boolean;
  /**
   * The operator's per-button icon (`bot.sysbtn_icon.renew`) — wins over an
   * icon the caption's own leading emoji would promote, exactly as it does for
   * the back/invite/help buttons.
   */
  readonly systemButtonIcons?: BotConfig['systemButtonIcons'] | null;
  /**
   * The operator's colour (`bot.sysbtn_style.renew`), as the panel spells it:
   * `DEFAULT | PRIMARY | SUCCESS | DANGER`. `null`/absent means «the bot's own»
   * — `primary` — so an install that never opened the map is unchanged, and
   * `DEFAULT` means the same thing: Telegram has no «default colour» for an
   * inline button, so the field is simply not sent.
   */
  readonly style?: 'DEFAULT' | 'PRIMARY' | 'SUCCESS' | 'DANGER' | null;
  readonly translator: TranslatorPort;
  readonly lang: SupportedLocale;
}

export function resolveRenewButton(inputs: ResolveRenewButtonInputs): RenewButtonSpec | null {
  // A customer with no subscription at all renews nothing — the trial button
  // (or «Тарифы») is their door.
  if (!inputs.hasSubscription) return null;

  const base = (inputs.miniAppUrl ?? '').replace(/\/+$/, '');
  const miniAppUrl = base.length > 0 ? `${base}${RENEW_PAGE_PATH}` : null;
  const hasMiniApp = typeof miniAppUrl === 'string' && miniAppUrl.length > 0;
  const hasUrl = typeof inputs.cabinetUrl === 'string' && inputs.cabinetUrl.length > 0;
  if (!hasMiniApp && !hasUrl) return null;

  // `renderSystemButton`, not `renderButtonLabel`: it layers the operator's
  // `bot.sysbtn_icon.<key>` slot over whatever the caption promotes, which is
  // how every other system button gets its icon.
  const label = renderSystemButton(
    inputs.translator.t('menu.btn_renew', inputs.lang),
    RENEW_BUTTON_KEY,
    {
      botEmojis: inputs.botEmojis,
      customEmojis: inputs.customEmojis,
      systemButtonIcons: inputs.systemButtonIcons ?? null,
      botEmojiOwnerHasPremium: inputs.ownerHasPremium ?? true,
    },
  );

  // The caption carries no emoji of its own (the pack's `menu.btn_renew` is
  // plain text), so a premium id is added here — the same way the trial button
  // does it. THE PANEL'S `RENEW` SLOT, not a hardcoded glyph: «Слоты эмодзи»
  // is where an operator binds one, and the per-button icon above wins over it.
  //
  // Premium-gated: Telegram draws `icon_custom_emoji_id` only for an owner with
  // Premium, and setting it anyway would DROP the unicode glyph that stands in
  // for it — the trial button shipped that bug once and showed no emoji at all
  // for a non-Premium owner.
  const hasPremium = inputs.ownerHasPremium ?? true;
  const premiumFromSlot = hasPremium ? resolvePremiumId('RENEW', inputs.botEmojis) : null;
  // The per-button pick on «Карта бота», or an emoji the operator typed into
  // the caption, both arrive as `label.iconCustomEmojiId` and win outright.
  const icon = label.iconCustomEmojiId ?? premiumFromSlot ?? undefined;

  let text = label.text;
  if (icon === undefined) {
    // No premium id drawn → the unicode glyph stands in. Not doubled when the
    // operator's own caption already opens with it.
    const glyph = resolveUnicode('RENEW', inputs.botEmojis);
    if (!text.trimStart().startsWith(glyph)) text = `${glyph} ${text}`;
  }

  return {
    text,
    iconCustomEmojiId: icon,
    miniAppUrl,
    url: inputs.cabinetUrl,
    // Absent → the bot's own colour, so an operator who never opened the map
    // keeps the button looking the way it shipped.
    ...(inputs.style === undefined || inputs.style === null ? {} : { style: inputs.style }),
  };
}
