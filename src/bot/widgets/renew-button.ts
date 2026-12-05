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
 */
import type { BotConfig, BotEmojiMap } from '../../infrastructure/bot-config/types.js';
import { renderButtonLabel } from '../../infrastructure/bot-config/emoji-utils.js';
import type { TranslatorPort } from '../../application/ports/translator.port.js';
import type { SupportedLocale } from '../../core/enums/locale.enum.js';
import type { RenewButtonSpec } from './main-keyboard.js';

/** The Mini App / cabinet page the button opens: multi-subscription renewal. */
export const RENEW_PAGE_PATH = '/renew';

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

  const label = renderButtonLabel(
    inputs.translator.t('menu.btn_renew', inputs.lang),
    inputs.botEmojis,
    inputs.customEmojis,
    inputs.ownerHasPremium ?? true,
  );

  return {
    text: label.text,
    iconCustomEmojiId: label.iconCustomEmojiId,
    miniAppUrl,
    url: inputs.cabinetUrl,
  };
}
