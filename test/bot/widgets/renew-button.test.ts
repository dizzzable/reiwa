/**
 * «Продлить» button resolver specs (completeness `cabinet-bot` D3).
 *
 * The bot screen had no door to renewal for a customer who already had a
 * subscription; the `renew` button is the mirror of the trial one: shown iff the
 * account has a subscription, targeting the Mini App's `/renew` page (or the
 * cabinet's renewal page with the magic-link token).
 */
import { describe, expect, it } from 'vitest';

import { resolveRenewButton } from '../../../src/bot/widgets/renew-button.js';
import type { BotEmojiMap } from '../../../src/infrastructure/bot-config/types.js';
import type { TranslatorPort } from '../../../src/application/ports/translator.port.js';

const translator: TranslatorPort = {
  t: (key) => key,
  resolveButtonLabel: (_id, fallback) => fallback,
};

const baseInputs = {
  hasSubscription: true,
  miniAppUrl: 'https://example.com/app',
  cabinetUrl: 'https://example.com/renew?signin=abc',
  botEmojis: {} as BotEmojiMap | null | undefined,
  translator,
  lang: 'ru' as const,
};

describe('resolveRenewButton', () => {
  it('hides the button when the account has no subscription', () => {
    expect(resolveRenewButton({ ...baseInputs, hasSubscription: false })).toBeNull();
  });

  it('hides the button when there is no usable target', () => {
    expect(
      resolveRenewButton({ ...baseInputs, miniAppUrl: null, cabinetUrl: null }),
    ).toBeNull();
  });

  it('opens the Mini App’s renewal page on the Mini App address', () => {
    const spec = resolveRenewButton(baseInputs);
    expect(spec).toEqual({
      text: 'menu.btn_renew',
      iconCustomEmojiId: undefined,
      miniAppUrl: 'https://example.com/app/renew',
      url: baseInputs.cabinetUrl,
    });
  });

  it('keeps the cabinet renewal page as the fallback when the Mini App is absent', () => {
    const spec = resolveRenewButton({ ...baseInputs, miniAppUrl: null });
    expect(spec?.miniAppUrl).toBeNull();
    expect(spec?.url).toBe(baseInputs.cabinetUrl);
  });

  it('renders the operator’s emoji tokens, promoting a leading pack emoji to the icon', () => {
    const FIRE = '5368324170671202286';
    const spec = resolveRenewButton({
      ...baseInputs,
      customEmojis: { fire: { id: FIRE, fallback: '🔥' } },
      ownerHasPremium: true,
      translator: { t: () => ':fire: Продлить', resolveButtonLabel: (_id, fallback) => fallback },
    });
    expect({ text: spec?.text, icon: spec?.iconCustomEmojiId }).toEqual({ text: 'Продлить', icon: FIRE });
  });
});
