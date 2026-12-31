// SDK 4.0 / 5.0 / 6.0 wire format. Keep Reiwa BFF and SPA projections identical.
// A closed player must not receive the script, saved inventory or a room snapshot.
import { z } from "zod/v4";

const source = (bytes: number) => z.string().max(bytes).refine(value =>
  !value.includes("\0") && !/[\uD800-\uDFFF]/u.test(value) && new TextEncoder().encode(value).length <= bytes);
const scalarText = (max: number) => z.string().max(max).refine(value =>
  !value.includes("\0") && !/[\uD800-\uDFFF]/u.test(value));
const route = z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/);
const routes = z.array(route).max(96).refine(values => new Set(values).size === values.length);
export const input50 = z.strictObject({
  accountId: z.string().min(1).max(96), id: z.uuid(), revision: z.int().positive(),
  requestId: z.uuid(), route, readonly: z.literal(true).optional(),
  args: z.array(z.union([scalarText(256), z.boolean(), z.int32()])).max(8),
});
export const live50 = input50.extend({
  readonly: z.literal(true), intervalMs: z.int().min(8000).max(60000),
});
const column = z.string().regex(/^[a-z][a-z0-9_]{0,30}$/)
  .refine(name => !["constructor","prototype","principal"].includes(name));
const row = z.record(column, z.union([scalarText(1024), z.boolean(), z.int32(), z.null()]))
  .refine(value => Object.keys(value).length > 0 && Object.keys(value).length <= 65 &&
    (value.id === undefined || (typeof value.id === "string" && /^[a-zA-Z0-9_-]{1,96}$/.test(value.id))));
const response = z.strictObject({rows: z.array(z.array(row).max(100)).min(1).max(32)});
export function reply50(value: unknown) {
  try {
    const raw = JSON.stringify(value);
    if (!raw || raw.length > 65536 || new TextEncoder().encode(raw).length > 65536) return null;
    const result = response.safeParse(value);
    return result.success && JSON.stringify(result.data) === raw ? result.data : null;
  } catch { return null; }
}
export const runtimeView40 = z.strictObject({
  platform: z.strictObject({
    webhookEvents:z.array(z.enum(["purchaseConfirmed","paymentReversed","planChanged","supportReply"]))
      .min(1).max(4).refine(items=>new Set(items).size===items.length).optional(),
    integrations:z.array(z.string().max(253).regex(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/))
      .min(1).max(16).refine(hosts => new Set(hosts).size === hosts.length).optional(),
    checkout: z.literal(true).optional(), fullstack: z.literal(true).optional(), replace: z.literal(true).optional(),
    ui: z.enum(["dom", "canvas", "hybrid"]), routes, readonly: routes, shared:z.boolean(), webhook:z.boolean(),
  }).refine(view => (view.fullstack || (!view.replace && !view.integrations && !view.webhookEvents && view.routes.length <= 24)) && view.readonly.every(name => view.routes.includes(name))).optional(),
  tournament: z.strictObject({
    days: z.int().min(1).max(90), scoring: z.enum(["best", "sum"]),
    startsOn: z.iso.date().refine(day => day >= "1970-01-01").optional(),
    prizes: z.array(z.int().min(1).max(16)).min(1).max(10),
  }).optional(),
  league: z.strictObject({
    rank: z.int().min(1).max(10).nullable(),
    standings: z.array(z.strictObject({ rank: z.int().min(1).max(10), score: z.int().min(1).max(90_000_000_000),
      self: z.boolean() })).max(10).refine(rows =>
      rows.every((row, i) => row.rank === i + 1) && rows.filter(row => row.self).length <= 1),
    prizeLabels: z.array(z.strictObject({ ru: z.string().min(1).max(120), en: z.string().min(1).max(120) })).min(1).max(10),
  }).optional(),
  unchanged: z.literal(true).optional(),
  js: source(1048576), html: source(16384), css: source(16384),
  width: z.int().min(240).max(1280), height: z.int().min(160).max(960),
  surface: z.enum(["2d", "webgl2"]), audio: z.boolean(),
  inputs: z.array(z.strictObject({ min: z.int32(), max: z.int32() }).refine(r => r.min <= r.max)).max(8),
  inventory: z.int().min(0).max(16), rooms: z.int().min(0).max(64),
  placements: z.array(z.enum(["profile", "home", "subscriptions", "bonuses", "admin",
    "plans", "support", "referrals", "transactions", "notifications", "faq", "promo", "events"])).min(1).max(13)
    .refine(rows => rows.length === new Set(rows).size),
  serverNow: z.int().nonnegative(), lastMoveAt: z.int().nonnegative().nullable(),
  inventoryValues: z.array(z.int32()).max(16),
  room: z.strictObject({
    id: z.int().min(1).max(64), version: z.int32().nonnegative(), values: z.array(z.int32()).length(8),
  }).nullable(),
}).refine(r => r.platform?.fullstack || (
  new TextEncoder().encode(r.js).length <= 262144 &&
  r.placements.every(slot => ["profile","home","subscriptions","bonuses","admin"].includes(slot))
)).refine(r => r.tournament ? !r.rooms && !!r.league && !!(r.js || r.unchanged) &&
  r.tournament.prizes.length === r.league.prizeLabels.length &&
  (!r.league.rank || r.league.rank <= r.tournament.prizes.length) : !r.league)
  .refine(r => r.js || r.unchanged ?
  (r.unchanged ? !r.js && !r.css && !r.html : !!r.js.trim()) &&
  r.inventoryValues.length === r.inventory &&
  (r.rooms ? !!r.room && r.room.id <= r.rooms : !r.room)
  : !r.inventoryValues.length && !r.room && !r.html && !r.css && r.lastMoveAt === null);
