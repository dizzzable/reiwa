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
const notice = z.object({
  id: z.uuid(),
  component: z.literal('notice'),
  tone: z.enum(['info', 'warning', 'success']),
  title: localized(64),
  message: localized(400),
  blocks, page,
});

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
