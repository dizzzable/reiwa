// Canonical SDK 2 / 3.3 contract. See scripts/sync-studio.mjs for the host copies.
import { z } from 'zod/v4';

export const studioPermissions = [
  'run.studio', 'store.self.state', 'store.admin.state', 'open.host',
  'read.self.subscriptions', 'read.self.deviceLimit', 'display.self.points',
] as const;
const value = z.int().min(-1000000).max(1000000);
const index = z.int().min(0).max(15);
const text = z.string().min(1).max(240).regex(/^(?=.*\S)[^\p{Cc}\u202a-\u202e\u2066-\u2069]+$/u)
  .refine(s => !/[\uD800-\uDFFF]/u.test(s));
const label = z.strictObject({ ru: text, en: text });
const source = z.union([index, z.enum(['points', 'subscriptions', 'deviceLimit'])]);
const test = z.strictObject({ source, op: z.enum(['eq', 'ne', 'lt', 'gte']), value });
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
// Names are local to the package. Do not accept arbitrary URLs, dot
// segments, escapes, case variants of an extension or absolute paths.
export const imageAsset = z.string().max(180).regex(/^assets\/(?:[A-Za-z0-9][A-Za-z0-9_-]{0,47}\/){0,3}[A-Za-z0-9][A-Za-z0-9_-]{0,47}\.(?:png|jpe?g|webp)$/);
export const fontAsset = z.string().max(180).regex(/^assets\/(?:[A-Za-z0-9][A-Za-z0-9_-]{0,47}\/){0,3}[A-Za-z0-9][A-Za-z0-9_-]{0,47}\.woff2$/);
const theme = z.strictObject({
  accent: hex.optional(), gradient: hex.optional(), angle: z.int().min(0).max(360).optional(),
  radius: z.int().min(0).max(32).optional(), spacing: z.int().min(4).max(32).optional(),
  font: z.enum(['inherit', 'rounded', 'serif', 'mono', 'system']).optional(),
  surface: z.enum(['plain', 'tint', 'gradient']).optional(),
});
const motion = z.strictObject({
  trigger: z.enum(['enter', 'tap', 'visible', 'change']),
  duration: z.int().min(80).max(900),
  easing: z.enum(['ease', 'linear', 'ease-out', 'ease-in-out']).optional(),
  frames: z.array(z.strictObject({
    x: z.int().min(-48).max(48).optional(), y: z.int().min(-48).max(48).optional(),
    scale: z.int().min(75).max(110).optional(), rotate: z.int().min(-25).max(25).optional(),
    opacity: z.int().min(0).max(100).optional(),
  })).min(1).max(5),
});
export const entrySkin = z.strictObject({
  bannerAsset: imageAsset.optional(),
  accent: hex, gradient: hex, radius: z.int().min(0).max(32),
  font: z.enum(['inherit', 'rounded', 'system', 'serif', 'mono']),
  duration: z.int().min(80).max(500), easing: z.enum(['ease', 'ease-in-out', 'ease-out', 'linear']),
});
const base = { label, iconAsset: imageAsset.optional(), icon: z.enum(['star', 'users', 'device', 'support', 'wallet', 'chart', 'gift', 'sparkles', 'shield', 'clock', 'book']).optional(),
  wide: z.boolean().optional(), when: test.optional(), theme: theme.optional(), motion: motion.optional() };
const mutation = z.strictObject({
  target: index, op: z.enum(['set', 'add', 'multiply', 'subtract', 'divide', 'random', 'roll']),
  value: z.union([value, z.strictObject({ from: source })]), when: test.optional(),
});
const item = z.discriminatedUnion('type', [
  z.strictObject({ ...base, type: z.literal('image'), asset: imageAsset, fit: z.enum(['cover', 'contain']).optional() }),
  z.strictObject({ ...base, type: z.literal('reset') }),
  z.strictObject({ ...base, type: z.literal('text'), style: z.enum(['heading', 'note', 'body']).optional() }),
  z.strictObject({ ...base, type: z.literal('metric'), source }),
  z.strictObject({ ...base, type: z.literal('progress'), source, max: z.int().min(1).max(1000000) }),
  z.strictObject({ ...base, type: z.literal('range'), target: index, min: value, max: value }),
  z.strictObject({ ...base, type: z.literal('select'), target: index, options: z.array(label).min(2).max(8) }),
  z.strictObject({ ...base, type: z.literal('button'), run: z.array(mutation).min(1).max(8).optional(), page: z.int().min(0).max(15).optional() }),
  z.strictObject({ ...base, type: z.literal('link'), to: z.enum(['subscriptions', 'devices', 'plans', 'support', 'transactions', 'analytics', 'users']) }),
]);
export const studioApp = z.strictObject({
  initial: z.array(value).max(16), persist: z.boolean().optional(), replaceActions: z.boolean().optional(),
  theme: theme.extend({ fontAsset: fontAsset.optional(), backgroundAsset: imageAsset.optional() }).optional(),
  motion: motion.optional(),
  pages: z.array(z.strictObject({
    title: label, modal: z.boolean().optional(), columns: z.union([z.literal(1), z.literal(2)]).optional(),
    items: z.array(item).min(1).max(32),
  })).min(1).max(16),
});
export const studio = z.strictObject({ admin: studioApp.optional(), cabinet: studioApp.optional() });
export const studioEvent = z.strictObject({
  sequence: z.int().min(0).max(2147483646), page: z.int().min(0).max(15), item: z.int().min(0).max(31), value: value.optional(),
});
export const studioState = z.strictObject({ sequence: z.int().nonnegative(), values: z.array(value).max(16) });
export const studioFacts = z.strictObject({
  points: z.int().optional(), subscriptions: z.int().nonnegative().optional(), deviceLimit: z.int().nonnegative().optional(),
});
export type StudioApp = z.infer<typeof studioApp>;
export type StudioEvent = z.infer<typeof studioEvent>;
export type StudioState = z.infer<typeof studioState>;
export type Facts = z.infer<typeof studioFacts>;
export type Surface = 'admin' | 'cabinet';
type Source = z.infer<typeof source>;
type Condition = z.infer<typeof test>;

export function studioGrants(app: StudioApp, side: Surface, slots: string[]): string[] | null {
  const targets = slots.filter(s => s.startsWith(side + '.'));
  const tab = targets.length === 1 && targets[0] === side + '.tabs';
  if (!targets.length || app.pages[0].modal || (app.persist && (!tab || !app.initial.length)) ||
      (app.replaceActions && (targets.length !== 1 || targets[0] !== side + '.dashboard'))) return null;
  const grants = new Set<string>(['run.studio']);
  if (app.persist) grants.add(side === 'admin' ? 'store.admin.state' : 'store.self.state');
  if (app.replaceActions) grants.add('layout.' + side + '.home');
  function valid(key: Source): boolean {
    if (typeof key === 'number') return key < app.initial.length;
    if (side !== 'cabinet' || !tab) return false;
    grants.add(key === 'points' ? 'display.self.points' : 'read.self.' + key);
    return true;
  }
  for (const page of app.pages) {
    for (const node of page.items) {
      if ((node.iconAsset && node.icon) || (node.type === 'image' && (node.icon || node.iconAsset))) return null;
      if ((node.when && !valid(node.when.source)) || ('source' in node && !valid(node.source)) ||
          ('target' in node && !valid(node.target))) return null;
      if (node.type === 'link') {
        if ((side === 'admin' ? ['devices'] : ['users', 'analytics']).includes(node.to)) return null;
        grants.add('open.host');
      }
      if (node.type === 'range' && (node.min >= node.max || app.initial[node.target] < node.min || app.initial[node.target] > node.max)) return null;
      if (node.type === 'select' && (app.initial[node.target] < 0 || app.initial[node.target] >= node.options.length)) return null;
      if (node.type === 'button') {
        if (node.page === undefined ? !node.run : !app.pages[node.page]) return null;
        for (const step of node.run ?? []) {
          if (!valid(step.target) || (typeof step.value !== 'number' && !valid(step.value.from)) ||
              (step.when && !valid(step.when.source))) return null;
        }
      }
    }
  }
  return [...grants];
}

export function sdkPermissions(api: string, ui: { slots: string[]; studio?: z.infer<typeof studio>; skin?: z.infer<typeof entrySkin>; home?: unknown; auth?: unknown;
  tab?: { questions?: unknown; destination?: string }; page?: unknown; blocks?: unknown }): string[] | null {
  if (api === '1-preview.1') return ui.studio || ui.skin ? null : [];
  if (api !== '2.0' && api !== '3.3') return null;
  if (ui.skin) return ui.auth && !ui.studio && (api === '3.3' || !ui.skin.bannerAsset) ? [] : null;
  if (api === '3.3' && !ui.studio) return [];
  if (!ui.studio || ui.auth || ui.home || ui.page || ui.blocks ||
      ui.tab?.questions || ui.tab?.destination || ui.slots.includes('cabinet.profile')) return null;
  const required = new Set<string>();
  for (const side of ['admin', 'cabinet'] as const) {
    const app = ui.studio[side];
    if (Boolean(app) !== ui.slots.some(s => s.startsWith(side + '.'))) return null;
    if (!app) continue;
    // Do not silently extend the wire contract of historical archives.
    if (api === '2.0' && (app.theme?.fontAsset || app.theme?.backgroundAsset || app.pages.length > 8 ||
      app.pages.some(page => page.items.length > 16 || page.items.some(node =>
        node.iconAsset || node.type === 'image' || node.type === 'reset')))) return null;
    const grants = studioGrants(app, side, ui.slots);
    if (!grants) return null;
    for (const grant of grants) required.add(grant);
  }
  return required.size ? [...required] : null;
}

export function readValue(key: Source, values: number[], facts: Facts) {
  return typeof key === 'number' ? values[key] : facts[key] ?? 0;
}
export function matches(condition: Condition | undefined, values: number[], facts: Facts) {
  if (!condition) return true;
  const n = readValue(condition.source, values, facts);
  switch (condition.op) {
    case 'eq': return n === condition.value;
    case 'ne': return n !== condition.value;
    case 'lt': return n < condition.value;
    case 'gte': return n >= condition.value;
  }
}

// Bounded, synchronous, no eval, host references, loops or dynamic property paths.
export function applyEvent(app: StudioApp, state: StudioState, event: StudioEvent, facts: Facts, random = Math.random): StudioState | null {
  const node = app.pages[event.page]?.items[event.item];
  const values = [...state.values];
  if (!node || state.sequence !== event.sequence || values.length !== app.initial.length || !matches(node.when, values, facts)) return null;
  if (node.type === 'reset' && event.value === undefined) {
    return { sequence: state.sequence + 1, values: [...app.initial] };
  }
  if (node.type === 'range' || node.type === 'select') {
    const n = event.value;
    if (n === undefined || !Number.isInteger(n) || (node.type === 'range' ? n < node.min || n > node.max : n < 0 || n >= node.options.length)) return null;
    values[node.target] = n;
  } else if (node.type === 'button' && node.run && event.value === undefined) {
    for (const step of node.run) {
      if (!matches(step.when, values, facts)) continue;
      const a = values[step.target];
      const b = typeof step.value === 'number' ? step.value : readValue(step.value.from, values, facts);
      const next = step.op === 'set' ? b : step.op === 'add' ? a + b : step.op === 'subtract' ? a - b :
        step.op === 'multiply' ? a * b : step.op === 'divide' ? a / b : step.op === 'roll' ? a + Math.trunc(random() * b) : random() * b;
      if (!Number.isFinite(next)) return null;
      values[step.target] = Math.max(-1000000, Math.min(1000000, Math.trunc(next)));
    }
  } else return null;
  return { sequence: state.sequence + 1, values };
}
