/**
 * Bot message builder specs — buildProfileSummary.
 *
 * Pins the rendered output of the greeting + per-subscription mini-profile
 * so admin-editable copy keeps producing the expected layout, custom_emoji
 * entities, and translation interpolation. UTF-16 entity offset arithmetic
 * is covered separately in `emoji-utils.test.ts`.
 */
import { describe, expect, it } from 'vitest';

import { buildProfileSummary } from '../../../src/infrastructure/bot-message/message-builder.js';
import type {
  BotEmojiMap,
  Subscription,
} from '../../../src/infrastructure/bot-config/types.js';
import type { TranslatorPort } from '../../../src/application/ports/translator.port.js';

/**
 * Stub translator that ships RU + EN packs for the keys this module
 * exercises. `vars` are interpolated via the same `{{name}}` shape as
 * the production translator so we cover the count/days flow without
 * pulling in the full Translator implementation.
 */
function buildStubTranslator(): TranslatorPort {
  const PACK = {
    ru: {
      'profile.subscription': 'Подписка',
      'profile.devices': 'Устройств: {{count}} доступно',
      'profile.devices_unlimited': 'Устройств: безлимит',
      'profile.traffic': 'Трафик',
      'profile.until': 'До',
      'profile.unlimited': 'Безлимит',
      'common.not_available': 'Н/Д',
    },
    en: {
      'profile.subscription': 'Subscription',
      'profile.devices': 'Devices: {{count}} available',
      'profile.devices_unlimited': 'Devices: unlimited',
      'profile.traffic': 'Traffic',
      'profile.until': 'Until',
      'profile.unlimited': 'Unlimited',
      'common.not_available': 'N/A',
    },
  } as const;
  return {
    t(key, lang, vars) {
      const raw = PACK[lang]?.[key as keyof (typeof PACK)['ru']] ?? key;
      if (vars === undefined) return raw;
      // `reduce<string>`: `raw` is a union of the literal strings in PACK, so
      // without the explicit type argument TS picks the overload whose
      // accumulator is the ENTRY tuple and the whole `t` stops being a
      // `(…) => string`.
      return Object.entries(vars).reduce<string>(
        (acc, [k, v]) => acc.replace(new RegExp(`\\{\\{${k}\\}\\}`, 'g'), String(v)),
        raw,
      );
    },
    resolveButtonLabel: (_id, fallback) => fallback,
  };
}

const ACTIVE_SUB: Subscription = {
  id: 1,
  status: 'ACTIVE',
  isTrial: false,
  trafficLimit: 10,
  trafficUsed: 0,
  deviceLimit: 1,
  expireAt: '2026-12-31T00:00:00.000Z',
  expiresAt: '2026-12-31T00:00:00.000Z',
  profileName: 'rz_user_sub',
  url: 'https://example.com/sub/1',
  plan: { id: 1, name: 'Premium', type: 'STANDARD' },
};

describe('buildProfileSummary', () => {
  const translator = buildStubTranslator();

  it('returns the welcome text alone when the user has no subscriptions', () => {
    const out = buildProfileSummary({
      firstName: 'Аня',
      subscriptions: [],
      welcomeTemplate: 'Привет, {{firstName}}!',
      translator,
      lang: 'ru',
    });
    expect(out.text).toBe('Привет, Аня!');
    expect(out.entities).toEqual([]);
  });

  it('substitutes {{firstName}} into the welcome template', () => {
    const out = buildProfileSummary({
      firstName: 'A',
      subscriptions: [ACTIVE_SUB],
      welcomeTemplate: 'Hi {{firstName}}',
      translator,
      lang: 'en',
    });
    expect(out.text).toContain('Hi A');
  });

  it('renders one block per subscription with profile name + devices + traffic + expiry (ru)', () => {
    const out = buildProfileSummary({
      firstName: 'A',
      subscriptions: [ACTIVE_SUB],
      welcomeTemplate: 'Hi {{firstName}}',
      translator,
      lang: 'ru',
    });
    expect(out.text).toContain('rz_user_sub');
    expect(out.text).toContain('Устройств: 1 доступно');
    expect(out.text).toContain('Трафик');
    expect(out.text).toContain('0% (0.00 / 10.00 GB)');
    expect(out.text).toContain('До:');
    expect(out.text).toContain('31.12.2026');
  });

  it('uses the en pack labels when lang=en', () => {
    const out = buildProfileSummary({
      firstName: 'A',
      subscriptions: [ACTIVE_SUB],
      welcomeTemplate: 'Hi {{firstName}}',
      translator,
      lang: 'en',
    });
    expect(out.text).toContain('Devices: 1 available');
    expect(out.text).toContain('Traffic');
    expect(out.text).toContain('Until:');
  });

  it('renders unlimited traffic without a percentage bar when trafficLimit is null', () => {
    const out = buildProfileSummary({
      firstName: 'A',
      subscriptions: [{ ...ACTIVE_SUB, trafficLimit: null }],
      welcomeTemplate: 'Hi',
      translator,
      lang: 'ru',
    });
    expect(out.text).toContain('Безлимит');
    expect(out.text).not.toContain('0%');
  });

  it('draws the unlimited traffic dot as the operator\'s premium emoji when one is set', () => {
    const out = buildProfileSummary({
      firstName: 'A',
      subscriptions: [{ ...ACTIVE_SUB, trafficLimit: null }],
      welcomeTemplate: 'Hi',
      botEmojis: { TRAFFIC_OK: { unicode: '🟢', tgEmojiId: '5368324170671202286' } },
      translator,
      lang: 'ru',
    });
    const dot = out.entities.find((entity) => entity.custom_emoji_id === '5368324170671202286');
    expect(dot).toBeDefined();
    expect(out.text.slice(dot?.offset, (dot?.offset ?? 0) + (dot?.length ?? 0))).toBe('🟢');
    expect(out.text).toContain('Безлимит');
  });

  it('draws the warning dot of a nearly spent plan the same way', () => {
    const out = buildProfileSummary({
      firstName: 'A',
      subscriptions: [{ ...ACTIVE_SUB, trafficLimit: 10, trafficUsed: 9 }],
      welcomeTemplate: 'Hi',
      botEmojis: { TRAFFIC_WARN: { unicode: '🟠', tgEmojiId: '5370869711888194012' } },
      translator,
      lang: 'ru',
    });
    const dot = out.entities.find((entity) => entity.custom_emoji_id === '5370869711888194012');
    expect(out.text.slice(dot?.offset, (dot?.offset ?? 0) + (dot?.length ?? 0))).toBe('🟠');
    expect(out.text).toContain('90%');
  });

  it('keeps the plain dot when no premium emoji is set for it', () => {
    const out = buildProfileSummary({
      firstName: 'A',
      subscriptions: [{ ...ACTIVE_SUB, trafficLimit: null }],
      welcomeTemplate: 'Hi',
      translator,
      lang: 'ru',
    });
    expect(out.text).toContain('🟢');
    expect(out.text).not.toContain('{{TRAFFIC_OK}}');
  });

  it('falls back to the plan name, then to "Подписка", when profileName is empty', () => {
    const fallbackToPlan = buildProfileSummary({
      firstName: 'A',
      subscriptions: [{ ...ACTIVE_SUB, profileName: null }],
      welcomeTemplate: 'Hi',
      translator,
      lang: 'ru',
    });
    expect(fallbackToPlan.text).toContain('Premium');

    const fallbackToKey = buildProfileSummary({
      firstName: 'A',
      subscriptions: [{ ...ACTIVE_SUB, profileName: null, plan: null }],
      welcomeTemplate: 'Hi',
      translator,
      lang: 'ru',
    });
    expect(fallbackToKey.text).toContain('Подписка');
  });

  it('emits a custom_emoji entity for SUB_PROFILE when configured', () => {
    const botEmojis: BotEmojiMap = {
      SUB_PROFILE: { unicode: '👤', tgEmojiId: '5275979556308674886' },
    };
    const out = buildProfileSummary({
      firstName: 'A',
      subscriptions: [ACTIVE_SUB],
      welcomeTemplate: 'Hi',
      botEmojis,
      translator,
      lang: 'ru',
    });
    expect(out.entities).toContainEqual(
      expect.objectContaining({
        type: 'custom_emoji',
        custom_emoji_id: '5275979556308674886',
      }),
    );
  });

  it('skips DELETED subscriptions', () => {
    const deleted: Subscription = { ...ACTIVE_SUB, status: 'DELETED', profileName: 'rz_old' };
    const out = buildProfileSummary({
      firstName: 'A',
      subscriptions: [deleted],
      welcomeTemplate: 'Hi',
      translator,
      lang: 'ru',
    });
    expect(out.text).toBe('Hi');
    expect(out.text).not.toContain('rz_old');
  });

  it('falls back to translated "not available" when expiry is missing', () => {
    const out = buildProfileSummary({
      firstName: 'A',
      subscriptions: [{ ...ACTIVE_SUB, expiresAt: null, expireAt: undefined }],
      welcomeTemplate: 'Hi',
      translator,
      lang: 'ru',
    });
    expect(out.text).toContain('До: Н/Д');
  });

  // «Тексты бота» overrides every key in these lines, and its emoji picker
  // writes `{{KEY}}` slots. Only the welcome template's slots were resolved, so
  // one in a line of the mini-profile reached the greeting as `{{GIFT}}`.
  it('resolves bot-emoji slots in the mini-profile lines, each with its entity', () => {
    const operator: TranslatorPort = {
      t: (key, lang, vars) =>
        key.startsWith('profile.') || key === 'common.not_available'
          ? `{{GIFT}} ${translator.t(key, lang, vars)}`
          : translator.t(key, lang, vars),
      resolveButtonLabel: (_id, fallback) => fallback,
    };
    // The subscription line falls to `profile.subscription`, the expiry to
    // `common.not_available`; the second block's traffic line is the unlimited one.
    const bare = { ...ACTIVE_SUB, profileName: null, plan: null, expiresAt: null, expireAt: undefined };
    const out = buildProfileSummary({
      firstName: 'A',
      subscriptions: [bare, { ...bare, id: 2, trafficLimit: null }],
      // A pack emoji ahead of every line, so the slots' entities have to be re-based past it.
      welcomeTemplate: ':fire: Hi',
      botEmojis: { GIFT: { unicode: '🎁', tgEmojiId: '5203996991054432397' } },
      customEmojis: { fire: { id: '5368324170671202286', fallback: '🔥' } },
      translator: operator,
      lang: 'ru',
    });

    expect(out.text).not.toContain('{{');
    // Per block: subscription, devices, traffic and the expiry line twice («До»,
    // «Н/Д») — and the unlimited traffic line once more, for «Безлимит».
    const gifts = [...out.text.matchAll(/🎁/gu)].map((match) => match.index);
    expect(gifts).toHaveLength(11);
    const giftEntities = out.entities.filter((e) => e.custom_emoji_id === '5203996991054432397');
    expect(giftEntities.map((e) => e.offset).sort((a, b) => a - b)).toEqual(gifts);
    expect(giftEntities.every((e) => e.length === 2)).toBe(true);
    expect(out.entities.filter((e) => e.custom_emoji_id === '5368324170671202286')).toEqual([
      { type: 'custom_emoji', offset: 0, length: 2, custom_emoji_id: '5368324170671202286' },
    ]);
  });
});
