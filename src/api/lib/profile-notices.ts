import { entrySkin, studioApp, studioState, studioEvent, studioFacts, studioGrants } from './studio.js';
import { z } from 'zod';
import { firstAnswer } from '../../infrastructure/config-versions/within-budget.js';

function localized(limit: number) {
  const text = z.string().max(limit * 2).regex(/\S/).refine(value =>
    !value.includes('\0') && !/[\uD800-\uDFFF]/u.test(value) && Array.from(value).length <= limit);
  return z.object({ ru: text, en: text });
}

const blockLabel = localized(64);
const blocks = z.array(z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('metric'), label: blockLabel, value: localized(40) }),
  z.strictObject({ type: z.literal('progress'), label: blockLabel, percent: z.int().min(0).max(100) }),
  z.strictObject({ type: z.literal('list'), items: z.array(localized(100)).min(1).max(5) }),
  z.strictObject({ type: z.literal('details'), label: blockLabel, body: localized(400) }),
])).min(1).max(4).optional();

const page = z.strictObject({
  label: blockLabel, title: blockLabel, message: localized(400), blocks,
  image: z.strictObject({
    png: z.string().min(80).max(4096).regex(/^iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/),
    alt: localized(100),
  }).optional(),
  code: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/).optional(),
}).optional();

// Project only the display contract. Never forward the upstream object itself.
const displayNotice = z.object({
  id: z.uuid(),
  component: z.literal('notice'),
  tone: z.enum(['info', 'warning', 'success']),
  title: localized(64),
  message: localized(400),
  actions: z.array(z.enum(['quests', 'plans', 'exchange'])).min(1).max(3)
    .refine(items => new Set(items).size === items.length).optional(),
  pointsGoal: z.strictObject({
    target: z.int().min(1).max(1_000_000),
    below: localized(200),
    reached: localized(200),
  }).optional(),
  blocks, page,
});

export const tabAnswer = z.union([z.strictObject({
  id: z.uuid(), accountId: z.string().min(1).max(96), revision: z.int().positive(),
  step: z.int().min(0).max(11), choice: z.int().min(0).max(3),
}), z.strictObject({
  id: z.uuid(), accountId: z.string().min(1).max(96), revision: z.int().positive(), event: studioEvent,
})]);
const tabCard = displayNotice.omit({ pointsGoal: true, actions: true }).extend({
  app: studioApp.optional(), state: studioState.optional(), facts: studioFacts.optional(),
  revision: z.int().positive(), icon: z.enum(['star', 'book', 'gift', 'game', 'help', 'chart']),
  destination: z.enum(['plans', 'quests', 'exchange']).optional(),
  total: z.int().min(0).max(12), step: z.int().min(0).max(12),
  prompt: z.object({ label: localized(200), choices: z.array(blockLabel).min(2).max(4) }).optional(),
  score: z.int().min(0).max(12).optional(), scored: z.int().min(1).max(12).optional(),
}).refine(card => {
  if (!card.app) return !card.state && !card.facts;
  const grants = studioGrants(card.app, 'cabinet', ['cabinet.tabs']);
  return !!grants && !!card.app.persist === !!card.state &&
    (!card.state || card.state.values.length === card.app.initial.length) &&
    Object.keys(card.facts ?? {}).every(name => grants.includes(name === 'points' ? 'display.self.points' : 'read.self.' + name));
}).refine(card => card.step <= card.total && (card.step < card.total) === !!card.prompt &&
  (card.scored === undefined ? card.score === undefined :
    !card.prompt && card.scored <= card.total && card.score !== undefined && card.score <= card.scored));

export async function readTabs(fetched: Promise<unknown>, accountId: string) {
  const result = z.object({ accountId: z.literal(accountId), cards: z.array(tabCard).max(4) })
    .safeParse(await firstAnswer({ fetched, budgetMs: 3000 }));
  return result.success ? result.data : null;
}

const auth = z.strictObject({
  layout: z.enum(['providers-first', 'form-first']),
  buttons: z.enum(['rows', 'icons', 'adaptive']),
  accountButton: z.enum(['standard', 'accent']).optional(),
  registerMessage: localized(120).optional(),
  order: z.array(z.enum(['TELEGRAM', 'GOOGLE', 'YANDEX', 'MAILRU'])).max(4)
    .refine(items => new Set(items).size === items.length),
  collapse: z.boolean(),
  sheet: z.enum(['glass', 'none']).optional(),
  width: z.enum(['narrow', 'medium', 'wide']).optional(),
  density: z.enum(['compact', 'regular']).optional(),
});
const placement = z.strictObject({
  position: z.enum(['before', 'after']), order: z.int().min(0).max(99),
});
const presentation = z.strictObject({
  registerTitle: localized(64).optional(),
  format: z.enum(['classic', 'split']).optional(),
  side: z.enum(['left', 'right']).optional(),
  visual: z.enum(['none', 'brand', 'effect', 'globe', 'globe-mesh', 'dither']).optional(),
  providerShape: z.enum(['pill', 'soft']).optional(),
});
const bannerScope = z.object({ revision: z.int().positive(), sha256: z.hash("sha256") });
const publicLayout = z.object({
  title: localized(64), message: localized(400), auth, skin: entrySkin.optional(),
  presentation: presentation.optional(),
});
const home = z.strictObject({
  cabinet: z.strictObject({
    order: z.array(z.enum(['connect', 'upgrade', 'renew', 'topUp']))
      .length(4).refine(items => new Set(items).size === items.length),
    columns: z.union([z.literal(2), z.literal(4)]),
  }).optional(),
});
const sectionCard = displayNotice.omit({ pointsGoal: true, actions: true }).extend({
  replace: z.literal(true).optional(),
  runtime: z.enum(['home', 'subscriptions', 'plans', 'support', 'referrals', 'transactions', 'notifications', 'faq', 'promo', 'events']).optional(),
  placement: placement.optional(), home: home.optional(), app: studioApp.optional(), revision: z.int().positive().optional(),
}).refine(card => !card.replace || !!card.runtime)
  .refine(card => !card.runtime || (!!card.revision && !card.app && !card.home && !card.page && !card.blocks))
  .refine(card => !card.app || (!!card.revision && !!studioGrants(card.app, 'cabinet', ['cabinet.dashboard'])));

export const sectionSlots = [
  'cabinet.dashboard', 'cabinet.subscription', 'cabinet.subscription.devices',
  'cabinet.subscription.connect', 'cabinet.partner', 'cabinet.plans',
  'cabinet.purchase', 'cabinet.renew', 'cabinet.upgrade',
  'cabinet.addons', 'cabinet.activity', 'cabinet.promo',
  'cabinet.referrals', 'cabinet.referrals.exchange', 'cabinet.wheel',
  'cabinet.events', 'cabinet.settings.transactions', 'cabinet.settings.faq',
  'cabinet.settings.notifications', 'cabinet.support',
] as const;
export const entrySlots = ['cabinet.login', 'cabinet.register'] as const;

// No private fields, identifiers, pages or actions can cross the guest boundary.
export function placementReader(fetchNotices: () => Promise<unknown>, guest: boolean) {
  async function load() {
    try {
      const raw = await firstAnswer({ fetched: fetchNotices(), budgetMs: guest ? 1000 : 2500 });
      if (raw === null) return null;
      if (!Array.isArray(raw)) return [];
      if (guest) {
        const layout = publicLayout.safeParse(raw.length === 1 ? raw[0] : null);
        if (!layout.success) return [];
        if (!layout.data.skin?.bannerAsset) return [layout.data];
        const banner = bannerScope.safeParse(raw[0]);
        return banner.success ? [{ ...layout.data, ...banner.data }] : [];
      }
      if (raw.length > 4) return [];
      return raw.flatMap(value => {
        const result = sectionCard.safeParse(value);
        return result.success ? [result.data] : [];
      });
    } catch { return null; }
  }
  let pending: ReturnType<typeof load> | undefined;
  return () => {
    pending ??= load().finally(() => { pending = undefined; });
    return pending;
  };
}

const quantity = z.int().min(-1_000_000).max(1_000_000);
const numericField = z.object({
  label: blockLabel, min: quantity, max: quantity, initial: quantity,
}).refine(field => field.min <= field.initial && field.initial <= field.max);

export const extensionComputeInput = z.strictObject({
  id: z.uuid(), revision: z.int().positive(), inputs: z.array(quantity).min(1).max(4),
});

// A compute-v2 call can use 5 s plus authenticated archive reads and transport.
export async function readExtensionCompute(fetched: Promise<unknown>, revision: number) {
  const result = z.object({
    revision: z.literal(revision), results: z.array(z.int32()).min(1).max(4),
  }).safeParse(await firstAnswer({ fetched, budgetMs: 9000 }));
  return result.success ? result.data : null;
}

const notice = z.discriminatedUnion('component', [
  displayNotice,
  z.object({
    id: z.uuid(), component: z.literal('compute'), revision: z.int().positive(),
    title: localized(64), message: localized(400), tone: z.enum(['info', 'warning', 'success']),
    compute: z.object({
      action: localized(32), inputs: z.array(numericField).min(1).max(4),
      outputs: z.array(z.object({
        label: blockLabel, labels: z.array(localized(100)).min(2).max(8).optional(),
      })).min(1).max(4),
    }),
  }),
  z.object({
    id: z.uuid(), component: z.literal('flow'), revision: z.int().positive(),
    title: localized(64), message: localized(400), tone: z.enum(['info', 'warning', 'success']),
    passPercent: z.int().min(1).max(100),
  }),
]);

export const extensionFlowInput = z.strictObject({
  id: z.uuid(), revision: z.int().positive(), path: z.array(z.int().min(0).max(3)).max(12),
});

const step = z.discriminatedUnion('done', [
  z.object({ done: z.literal(false), text: localized(200), choices: z.array(blockLabel).min(2).max(4) }),
  z.object({ done: z.literal(true), score: z.int().min(0), total: z.int().min(1).max(12), passed: z.boolean() }),
]);

export async function readExtensionFlow(fetched: Promise<unknown>, answered: number) {
  const result = step.safeParse(await firstAnswer({ fetched, budgetMs: 2500 }));
  if (!result.success) return null;
  const data = result.data;
  if (data.done ? data.total !== answered || data.score > data.total : answered >= 12) return null;
  return data;
}

const balance = z.object({
  accountId: z.string().min(1).max(96),
  points: z.int().min(-2_147_483_648).max(2_147_483_647),
  ids: z.array(z.uuid()).min(1).max(4),
});

// Private per request. Never share this promise with the anonymous notice reader.
export async function readExtensionPoints(fetched: Promise<unknown>, expectedId?: string) {
  const result = balance.safeParse(await firstAnswer({ fetched, budgetMs: 2500 }));
  if (!result.success || (expectedId !== undefined && result.data.accountId !== expectedId)) return null;
  return result.data;
}

function project(input: unknown) {
  if (!Array.isArray(input) || input.length > 4) return [];
  const cards = new Map<string, z.infer<typeof notice>>();
  for (const value of input) {
    const result = notice.safeParse(value);
    if (result.success) cards.set(result.data.id, result.data);
  }
  return [...cards.values()];
}

export function profileNoticeReader(fetchNotices: () => Promise<unknown>) {
  // The projection is identical for all signed-in subscribers. Coalesce concurrent
  // requests only; a completed response can already have been revoked.
  let pending: Promise<ReturnType<typeof project>> | undefined;
  async function load() {
    try {
      return project(await firstAnswer({ fetched: fetchNotices(), budgetMs: 2500 }));
    } catch {
      return [];
    }
  }
  return () => {
    pending ??= load().finally(() => { pending = undefined; });
    return pending;
  };
}
