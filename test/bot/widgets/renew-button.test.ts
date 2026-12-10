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
      // The pack caption carries no emoji of its own any more — the glyph is
      // added here, from the `RENEW` slot, so a premium id can replace it
      // without leaving the unicode one in front of it.
      text: '🔁 menu.btn_renew',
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

  /**
   * The premium emoji, which is what an operator actually sees on the button.
   *
   * The glyph comes from the panel's `RENEW` slot — «Эмодзи-паки» → «Слоты
   * эмодзи» — the same way the trial button takes `TRIAL`. A per-button pick on
   * «Карта бота» wins over it, and a non-Premium owner must keep the unicode
   * glyph rather than losing the emoji entirely.
   */
  it('draws the premium emoji from the RENEW slot, without doubling the glyph', () => {
    const PREMIUM = '5276422526350681413'
    const spec = resolveRenewButton({
      ...baseInputs,
      botEmojis: { RENEW: { unicode: '🔁', tgEmojiId: PREMIUM } },
    })
    expect(spec?.iconCustomEmojiId).toBe(PREMIUM)
    // One glyph, not two: the unicode prefix is not added when the premium id
    // is drawn.
    expect(spec?.text).toBe('menu.btn_renew')
  })

  it('keeps the unicode glyph for an owner without Premium, and for an unbound slot', () => {
    const PREMIUM = '5276422526350681413'
    // A non-Premium owner cannot render `icon_custom_emoji_id`: setting it
    // anyway would drop the glyph that stands in for it and leave the button
    // with no emoji at all — the bug the trial button shipped once.
    const noPremium = resolveRenewButton({
      ...baseInputs,
      botEmojis: { RENEW: { unicode: '🔁', tgEmojiId: PREMIUM } },
      ownerHasPremium: false,
    })
    expect(noPremium?.iconCustomEmojiId).toBeUndefined()
    expect(noPremium?.text).toBe('🔁 menu.btn_renew')

    // Slot present but unbound: `tgEmojiId` is optional in the wire type, so
    // «no premium id» arrives as an absent field — same unicode, no icon.
    const unbound = resolveRenewButton({
      ...baseInputs,
      botEmojis: { RENEW: { unicode: '🔁' } },
    })
    expect(unbound?.iconCustomEmojiId).toBeUndefined()
    expect(unbound?.text).toBe('🔁 menu.btn_renew')
  })

  it('prefers a per-button icon from «Карта бота» over the RENEW slot', () => {
    // Two places can carry the emoji; the one the operator picked on the button
    // itself is the more specific, so it wins.
    const SLOT = '5276422526350681413'
    const PER_BUTTON = '5368324170671202286'
    const spec = resolveRenewButton({
      ...baseInputs,
      botEmojis: { RENEW: { unicode: '🔁', tgEmojiId: SLOT } },
      systemButtonIcons: { renew: PER_BUTTON },
    })
    expect(spec?.iconCustomEmojiId).toBe(PER_BUTTON)
    expect(spec?.text).toBe('menu.btn_renew')
  })
});
