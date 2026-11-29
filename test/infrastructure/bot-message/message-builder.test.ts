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

/**
 * A subscription issued from a plan of two parts has two Remnawave profiles,
 * each with its own traffic. The panel sends them as `parts`, and the
 * mini-profile shows a traffic line per part — the first under SUB_TRAFFIC,
 * the second under its own SUB_TRAFFIC_2 — captioned as the plan captions them.
 */
describe('buildProfileSummary — a subscription of two parts', () => {
  const translator = buildStubTranslator();

  /** Noon, so the date reads the same in every time zone the suite runs in. */
  const SUB: Subscription = { ...ACTIVE_SUB, expireAt: undefined, expiresAt: '2026-12-31T12:00:00.000Z' };

  const HEAD = ['Hi', '', '👤 rz_user_sub', '📱 Устройств: 1 доступно'];
  const TAIL = '📅 До: 31.12.2026';

  function summary(
    subscription: Subscription,
    options: { botEmojis?: BotEmojiMap; ownerHasPremium?: boolean; lang?: 'ru' | 'en' } = {},
  ): ReturnType<typeof buildProfileSummary> {
    return buildProfileSummary({
      firstName: 'A',
      subscriptions: [subscription],
      welcomeTemplate: 'Hi',
      botEmojis: options.botEmojis,
      ownerHasPremium: options.ownerHasPremium,
      translator,
      lang: options.lang ?? 'ru',
    });
  }

  // What every subscription without `parts` got before the second part
  // existed — one traffic line — to the character.
  it('keeps the single traffic line of an ordinary subscription as it was', () => {
    expect(summary({ ...SUB, trafficLimit: 50, trafficUsed: 41 }).text).toBe(
      [...HEAD, '📈 Трафик — 🟠 ███████████░░░ 82% (41.00 / 50.00 GB)', TAIL].join('\n'),
    );
    expect(summary({ ...SUB, trafficLimit: null }).text).toBe(
      [...HEAD, '📈 Трафик — 🟢 Безлимит', TAIL].join('\n'),
    );
    expect(summary({ ...SUB, status: 'LIMITED', trafficLimit: 10, trafficUsed: 3 }).text).toBe(
      [...HEAD, '📈 Трафик — 🔴 ████░░░░░░░░░░ 30% (3.00 / 10.00 GB)', TAIL].join('\n'),
    );

    const premium = summary(SUB, { botEmojis: { SUB_TRAFFIC: { unicode: '📈', tgEmojiId: '5278778882848220741' } } });
    expect(premium.text).toBe([...HEAD, '📈 Трафик — 🟢 ░░░░░░░░░░░░░░ 0% (0.00 / 10.00 GB)', TAIL].join('\n'));
    expect(premium.entities).toEqual([
      { type: 'custom_emoji', offset: premium.text.indexOf('📈'), length: 2, custom_emoji_id: '5278778882848220741' },
    ]);
  });

  type Part = NonNullable<Subscription['parts']>[number];
  const PRIMARY: Part = {
    key: 'primary',
    label: 'Обычные',
    trafficLimit: null,
    trafficUsed: 12.5,
    limited: false,
    shownInApp: false,
  };
  const SECONDARY: Part = {
    key: 'secondary',
    label: 'Обход',
    trafficLimit: 50,
    trafficUsed: 41,
    limited: false,
    shownInApp: true,
  };

  it('shows a traffic line per part, each under the plan’s caption, in place of the one', () => {
    const out = summary({ ...SUB, parts: [PRIMARY, SECONDARY] });
    expect(out.text).toBe(
      [...HEAD, '📈 Обычные — 🟢 Безлимит', '🛡 Обход — 🟠 ███████████░░░ 82% (41.00 / 50.00 GB)', TAIL].join('\n'),
    );
    expect(out.entities).toEqual([]);
    // The subscription's own figures are the first part's: not a third line.
    expect(out.text).not.toContain('Трафик');
    expect(out.text).not.toContain('10.00 GB');
  });

  it('says «unlimited» in the customer’s language', () => {
    const out = summary({ ...SUB, parts: [PRIMARY, SECONDARY] }, { lang: 'en' });
    expect(out.text).toContain('\n📈 Обычные — 🟢 Unlimited\n🛡 Обход — 🟠 ███████████░░░ 82% (41.00 / 50.00 GB)\n');
  });

  it('counts each part’s dot from that part alone', () => {
    const reached = summary({
      ...SUB,
      parts: [
        { ...PRIMARY, trafficLimit: 10, trafficUsed: 10 },
        { ...SECONDARY, trafficLimit: 100, trafficUsed: 20 },
      ],
    });
    expect(reached.text).toContain('\n📈 Обычные — 🔴 ██████████████ 100% (10.00 / 10.00 GB)\n');
    expect(reached.text).toContain('\n🛡 Обход — 🟢 ███░░░░░░░░░░░ 20% (20.00 / 100.00 GB)\n');

    // The panel calls a part spent before the figures say so.
    const spent = summary({ ...SUB, parts: [PRIMARY, { ...SECONDARY, trafficUsed: 30, limited: true }] });
    expect(spent.text).toContain('\n📈 Обычные — 🟢 Безлимит\n');
    expect(spent.text).toContain('\n🛡 Обход — 🔴 ████████░░░░░░ 60% (30.00 / 50.00 GB)\n');

    // A LIMITED subscription does not paint the part that is not spent.
    const limited = summary({ ...SUB, status: 'LIMITED', parts: [PRIMARY, { ...SECONDARY, trafficUsed: 5 }] });
    expect(limited.text).toContain('\n📈 Обычные — 🟢 Безлимит\n');
    expect(limited.text).toContain('\n🛡 Обход — 🟢 █░░░░░░░░░░░░░ 10% (5.00 / 50.00 GB)\n');
  });

  it('gives the second line its own icon — SUB_TRAFFIC_2, premium like SUB_TRAFFIC — and the dots theirs', () => {
    const botEmojis: BotEmojiMap = {
      SUB_TRAFFIC: { unicode: '📈', tgEmojiId: '5278778882848220741' },
      SUB_TRAFFIC_2: { unicode: '🛡', tgEmojiId: '5251203410396458957' },
      TRAFFIC_OK: { unicode: '🟢', tgEmojiId: '5368324170671202286' },
      TRAFFIC_WARN: { unicode: '🟠', tgEmojiId: '5370869711888194012' },
    };
    // An emoji in a caption is two UTF-16 units ahead of that line's dot.
    const parts = [{ ...PRIMARY, label: '🏠 Обычные' }, SECONDARY];
    const out = summary({ ...SUB, parts }, { botEmojis });

    expect(out.text).toContain('\n📈 🏠 Обычные — 🟢 Безлимит\n🛡 Обход — 🟠 ███████████░░░ 82% (41.00 / 50.00 GB)\n');
    const at = (glyph: string, id: string) => ({
      type: 'custom_emoji',
      offset: out.text.indexOf(glyph),
      length: 2,
      custom_emoji_id: id,
    });
    expect([...out.entities].sort((a, b) => a.offset - b.offset)).toEqual([
      at('📈', '5278778882848220741'),
      at('🟢', '5368324170671202286'),
      at('🛡', '5251203410396458957'),
      at('🟠', '5370869711888194012'),
    ]);
    for (const entity of out.entities) {
      expect(out.text.slice(entity.offset, entity.offset + entity.length)).toMatch(/^(📈|🟢|🛡|🟠)$/u);
    }

    // An owner without Premium gets the same text and no entities.
    const plain = summary({ ...SUB, parts }, { botEmojis, ownerHasPremium: false });
    expect(plain.text).toBe(out.text);
    expect(plain.entities).toEqual([]);
  });

  it('draws the second line with 🛡 until the operator sets a glyph of their own', () => {
    expect(summary({ ...SUB, parts: [PRIMARY, SECONDARY] }).text).toContain('\n🛡 Обход — ');
    const own = summary({ ...SUB, parts: [PRIMARY, SECONDARY] }, { botEmojis: { SUB_TRAFFIC_2: { unicode: '🚀' } } });
    expect(own.text).toContain('\n🚀 Обход — ');
    expect(own.text).not.toContain('🛡');
    expect(own.entities).toEqual([]);

    // The built-in glyph is one code point, so a premium emoji bound to the
    // key before any glyph is typed covers the whole of it.
    const bound = summary(
      { ...SUB, parts: [PRIMARY, SECONDARY] },
      { botEmojis: { SUB_TRAFFIC_2: { tgEmojiId: '5251203410396458957' } } },
    );
    expect(bound.text).toContain('\n🛡 Обход — ');
    expect(bound.entities).toEqual([
      { type: 'custom_emoji', offset: bound.text.indexOf('🛡'), length: 2, custom_emoji_id: '5251203410396458957' },
    ]);
  });

  it('prints a caption as the operator typed it, on one line', () => {
    const botEmojis: BotEmojiMap = { GIFT: { unicode: '🎁', tgEmojiId: '5203996991054432397' } };
    const out = summary(
      { ...SUB, parts: [{ ...PRIMARY, label: '{{GIFT}} VIP' }, { ...SECONDARY, label: 'Обход\nблокировок' }] },
      { botEmojis },
    );
    // A caption is the plan's, not a «Тексты бота» key: its `{{…}}` is text.
    expect(out.text).toContain('\n📈 {{GIFT}} VIP — 🟢 Безлимит\n');
    expect(out.text).toContain('\n🛡 Обход блокировок — 🟠 ');
    expect(out.entities).toEqual([]);

    // A blank one cannot leave the line opening with a dash.
    const blank = summary({ ...SUB, parts: [{ ...PRIMARY, label: '   ' }, SECONDARY] });
    expect(blank.text).toContain('\n📈 Трафик — 🟢 Безлимит\n');
  });

  it('resolves the slots of the operator’s «unlimited» in a part’s line, entity and all', () => {
    const operator: TranslatorPort = {
      t: (key, lang, vars) =>
        key === 'profile.unlimited' ? `{{GIFT}} ${translator.t(key, lang, vars)}` : translator.t(key, lang, vars),
      resolveButtonLabel: (_id, fallback) => fallback,
    };
    const out = buildProfileSummary({
      firstName: 'A',
      subscriptions: [{ ...SUB, parts: [PRIMARY, SECONDARY] }],
      welcomeTemplate: 'Hi',
      botEmojis: { GIFT: { unicode: '🎁', tgEmojiId: '5203996991054432397' } },
      translator: operator,
      lang: 'ru',
    });
    expect(out.text).toContain('\n📈 Обычные — 🟢 🎁 Безлимит\n');
    expect(out.entities).toEqual([
      { type: 'custom_emoji', offset: out.text.indexOf('🎁'), length: 2, custom_emoji_id: '5203996991054432397' },
    ]);
  });

  // `getAll` is not validated on the way in: anything but the two parts must
  // leave the subscription its single line, not break `/start`.
  it.each<[string, unknown]>([
    ['an empty list', []],
    ['one part', [PRIMARY]],
    ['two first parts', [PRIMARY, PRIMARY]],
    ['entries that are not parts', [null, 'secondary', { key: 'secondary' }]],
    ['something that is not a list', { primary: PRIMARY, secondary: SECONDARY }],
  ])('reads %s as an ordinary subscription', (_name, parts) => {
    const out = summary({ ...SUB, parts: parts as Subscription['parts'] });
    expect(out.text).toBe([...HEAD, '📈 Трафик — 🟢 ░░░░░░░░░░░░░░ 0% (0.00 / 10.00 GB)', TAIL].join('\n'));
  });
});
