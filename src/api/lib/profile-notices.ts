import { z } from 'zod';
import { firstAnswer } from '../../infrastructure/config-versions/within-budget.js';

function localized(limit: number) {
  const text = z.string().max(limit * 2).regex(/\S/).refine(value =>
    !value.includes('\0') && !/[\uD800-\uDFFF]/u.test(value) && Array.from(value).length <= limit);
  return z.object({ ru: text, en: text });
}

// Project only the display contract. Never forward the upstream object itself.
const notice = z.object({
  id: z.uuid(),
  component: z.literal('notice'),
  tone: z.enum(['info', 'warning', 'success']),
  title: localized(64),
  message: localized(400),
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
  let pending: Promise<unknown> | undefined;
  return async () => {
    pending ??= fetchNotices().finally(() => { pending = undefined; });
    try {
      return project(await firstAnswer({ fetched: pending, budgetMs: 2500 }));
    } catch {
      return [];
    }
  };
}
