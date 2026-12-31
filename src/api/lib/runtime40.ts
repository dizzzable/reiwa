// SDK 4.0 wire format. Keep Reiwa BFF and SPA projections identical.
// A closed player must not receive the script, saved inventory or a room snapshot.
import { z } from "zod/v4";

const source = (bytes: number) => z.string().max(bytes).refine(value =>
  !value.includes("\0") && !/[\uD800-\uDFFF]/u.test(value) && new TextEncoder().encode(value).length <= bytes);
export const runtimeView40 = z.strictObject({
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
  js: source(262144), html: source(16384), css: source(16384),
  width: z.int().min(240).max(1280), height: z.int().min(160).max(960),
  surface: z.enum(["2d", "webgl2"]), audio: z.boolean(),
  inputs: z.array(z.strictObject({ min: z.int32(), max: z.int32() }).refine(r => r.min <= r.max)).max(8),
  inventory: z.int().min(0).max(16), rooms: z.int().min(0).max(64),
  placements: z.array(z.enum(["profile", "home", "subscriptions", "bonuses", "admin"])).min(1).max(5)
    .refine(rows => rows.length === new Set(rows).size),
  serverNow: z.int().nonnegative(), lastMoveAt: z.int().nonnegative().nullable(),
  inventoryValues: z.array(z.int32()).max(16),
  room: z.strictObject({
    id: z.int().min(1).max(64), version: z.int32().nonnegative(), values: z.array(z.int32()).length(8),
  }).nullable(),
}).refine(r => r.tournament ? !r.rooms && !!r.league && !!(r.js || r.unchanged) &&
  r.tournament.prizes.length === r.league.prizeLabels.length &&
  (!r.league.rank || r.league.rank <= r.tournament.prizes.length) : !r.league)
  .refine(r => r.js || r.unchanged ?
  (r.unchanged ? !r.js && !r.css && !r.html : !!r.js.trim()) &&
  r.inventoryValues.length === r.inventory &&
  (r.rooms ? !!r.room && r.room.id <= r.rooms : !r.room)
  : !r.inventoryValues.length && !r.room && !r.html && !r.css && r.lastMoveAt === null);
