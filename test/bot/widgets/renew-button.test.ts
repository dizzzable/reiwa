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

  /**
   * ── Editable like every other button (owner's rule, 10.12.2026) ───────────
   *
   * The map's card for a system button edits caption, icon, colour and «show it
   * at all»; this resolves the icon and the colour. The caption is already
   * covered above (it is the label the translator returns), the switch is
   * gated in `start.ts`, and WHAT the button opens stays the bot's — a renewal
   * door that led somewhere else would not be one.
   */
  it('takes the operator’s icon slot over the caption’s own emoji', () => {
    const SLOT = '5368324170671202286';
    const CAPTION = '5203996991054432397';
    const spec = resolveRenewButton({
      ...baseInputs,
      botEmojis: { TRIAL: { unicode: '🆓', tgEmojiId: CAPTION } },
      systemButtonIcons: { renew: SLOT },
      translator: { t: () => '🆓 Продлить', resolveButtonLabel: (_id, fallback) => fallback },
    });
    // The explicit slot wins, exactly as it does for back/invite/help.
    expect(spec?.iconCustomEmojiId).toBe(SLOT);
  })

  it('carries the operator’s colour, and no colour at all when they picked none', () => {
    for (const [style, expected] of [
      ['SUCCESS', 'SUCCESS'],
      ['DANGER', 'DANGER'],
      ['DEFAULT', 'DEFAULT'],
    ] as const) {
      expect(resolveRenewButton({ ...baseInputs, style })?.style).toBe(expected);
    }
    // Absent — the state of every install that never opened the map.
    expect(resolveRenewButton(baseInputs)).not.toHaveProperty('style');
    expect(resolveRenewButton({ ...baseInputs, style: null })).not.toHaveProperty('style');
  })
});
