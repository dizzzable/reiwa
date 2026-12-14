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

const quantity = z.int().min(-1_000_000).max(1_000_000);
const numericField = z.object({
  label: blockLabel, min: quantity, max: quantity, initial: quantity,
}).refine(field => field.min <= field.initial && field.initial <= field.max);

export const extensionComputeInput = z.strictObject({
  id: z.uuid(), revision: z.int().positive(), inputs: z.array(quantity).min(1).max(4),
});

export async function readExtensionCompute(fetched: Promise<unknown>, revision: number) {
  const result = z.object({
    revision: z.literal(revision), results: z.array(z.int32()).min(1).max(4),
  }).safeParse(await firstAnswer({ fetched, budgetMs: 2500 }));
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
