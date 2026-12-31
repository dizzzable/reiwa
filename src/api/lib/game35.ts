import { runtimeView40 } from "./runtime40.js";
import { z } from "zod/v4";
import { sample37, studioView37 } from "./studio37.js";
import { firstAnswer } from "../../infrastructure/config-versions/within-budget.js";

const accountId = z.string().min(1).max(96);
const command = { accountId, id: z.uuid(), revision: z.int().positive(), sequence: z.int().nonnegative(),
  subscriptionId: z.string().min(1).max(96).nullable(), requestId: z.uuid() };
const knownRuntimes = z.array(z.strictObject({ id: z.uuid(), revision: z.int().positive() })).min(1).max(4)
  .refine(rows => rows.length === new Set(rows.map(r => r.id)).size).optional();
export const input35 = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('list'), accountId, knownRuntimes }),
  z.strictObject({ action: z.literal('open'), accountId, id:z.uuid(), revision:z.int().positive(), knownRuntimes }),
  z.strictObject({ action: z.literal('start'), ...command, sceneId: z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/).optional() }),
  z.strictObject({ action: z.literal('podium'), ...command }),
  z.strictObject({ action: z.literal('finish'), ...command, roundId: z.uuid(),
    samples: z.union([
      z.array(z.tuple([z.int().min(0).max(1000), z.int().min(0).max(1000), z.int().min(0).max(180000)])).min(1).max(240),
      z.array(sample37).min(1).max(200).refine(rows =>
        rows.every((row, i) => row[4] <= row[5] && (!i || (row[4] >= rows[i - 1]![5] && row[5] - rows[i - 1]![5] >= 100)))),
    ]) }),
  z.strictObject({ action: z.literal('leave'), ...command }),
  z.strictObject({ action: z.literal('join'), ...command }),
  z.strictObject({ action: z.literal('move'), ...command, move: z.int().min(1).max(8),
    knownRuntimes, values: z.array(z.int32()).max(8).optional(), roomVersion: z.int32().nonnegative().optional(),
    confirmation: z.string().regex(/^\d{13}\.[a-f0-9]{64}$/).optional() }),
]);

// Legacy Telegram sessions store a numeric userId, not the cabinet account ID.
export async function legacyGameAccount(fetched: Promise<unknown>) {
  const session = z.object({ id: accountId }).safeParse(await firstAnswer({ fetched, budgetMs: 2000 }));
  return session.success ? session.data.id : undefined;
}
const event = z.enum(["registration", "firstPurchase", "renewal", "addon", "referral", "login",
  "birthday", "refund", "chargeback", "expiry", "schedule"]);
const reason = z.enum(["age", "paid", "plan", "attempts", "points", "subscription", "budget",
  "invalid", "stale", "paused", "busy", "confirm"]);
const number = z.int().nonnegative();
const text = z.string().min(1).max(1000);
const localized = z.object({ ru: text, en: text });
const game = z.object({
  forms80:z.literal(true).optional(), sdk70:z.literal(true).optional(), app:z.literal(true).optional(),
  runtime: runtimeView40.optional(),
  studio: studioView37.optional(),
  board: z.strictObject({
    columns: z.int().min(1).max(5),
    actions: z.array(z.strictObject({
      glyph: z.enum(['orb', 'roofs', 'gift', 'star', 'target', 'coin', 'bolt', 'heart']),
      meter: z.strictObject({ counter: z.int().min(0).max(2), goal: z.int().min(1).max(1_000_000) }).optional(),
      blocked: z.array(z.strictObject({ counter: z.int().min(0).max(2), value: z.int().min(0).max(1_000_000) })).max(8),
    })).min(1).max(8),
  }).optional(),
  arena: z.object({
    scene: z.enum(['rooftops','orbit','garden','arcade','custom']),
    artwork: z.array(z.strictObject({
      on: z.enum(['board', 'target', 'active', 'idle']),
      tone: z.enum(['accent', 'ink', 'text', 'surface']),
      motion: z.enum(['none', 'float', 'pulse', 'spin']),
      opacity: z.int().min(1).max(100),
      points: z.array(z.tuple([z.int().min(-100).max(100), z.int().min(-100).max(100)])).min(3).max(24),
    })).max(16).optional(),
    targets: z.array(z.object({ x: number.max(1000), y: number.max(1000), radius: number.min(30).max(350) })).min(1).max(32),
    shots: number.min(1).max(240), seconds: number.min(5).max(180), intervalMs: number.min(80).max(3000),
    threshold: number.min(1).max(240), dailyCodes: z.array(number.max(16)).max(10),
    rank: number.min(1).max(10).nullable(), lastHits: number.max(240).nullable(),
    round: z.object({ id: z.uuid(), targets: z.array(number.max(31)).min(1).max(240),
      start: number, deadline: number, serverNow: number }).nullable(),
  }).refine(a => !a.round || (a.round.targets.length === a.shots && a.round.targets.every(i => i < a.targets.length) &&
    a.round.deadline === a.round.start + a.seconds * 1000)).optional(),
  id: z.uuid(), revision: z.int().positive(), sequence: number, title: localized, message: localized,
  moves: z.array(z.object({ label: localized, cost: number.max(1_000_000) })).max(8),
  events: z.array(event).max(11), readUser: z.boolean(), readSubscription: z.boolean(),
  joined: z.boolean(), requiresSubscription: z.boolean(), subscriptionId: text.nullable(),
  subscriptions: z.array(z.object({ id: text, name: text })).max(500),
  state: z.tuple([number, number, number]), labels: z.array(localized).max(3),
  remaining: number, points: number.nullable(),
  leaders: z.array(z.object({ rank: number, score: number, self: z.boolean() })).max(100),
  last: z.object({ kind: text, amount: number, label: localized, promoCode: text.optional() }).nullable(),
}).refine(g => (!g.sdk70 || !!g.runtime?.platform?.fullstack) &&
  (g.sdk70 || (!g.runtime?.platform?.integrations && !g.runtime?.platform?.webhookEvents)) &&
  (g.app ? g.sdk70 && !g.moves.length && !g.labels.length && !g.points && !g.last && !g.leaders.length &&
    !g.runtime?.rooms && !g.runtime?.tournament : g.moves.length > 0 && g.labels.length === 3) &&
  (!g.runtime || (!g.studio && !g.arena && !g.board &&
    (!g.runtime.tournament || (!g.events.length && g.moves.every(move => move.cost === 0))) &&
    (g.joined || (!g.runtime.js && !g.runtime.unchanged)) && (!g.runtime.rooms || (!g.events.length && !g.readUser && !g.readSubscription)))) &&
  (!g.board || (!g.arena && g.board.actions.length === g.moves.length)) &&
  (!g.studio || (!g.arena && !g.board && g.moves.length === 2 && g.moves.every(move => move.cost === 0) &&
    (g.joined || (!g.studio.round && g.studio.rank === null)))));
const reply = z.object({
  games: z.array(game).max(50).refine(rows => new Set(rows.map(g => g.id)).size === rows.length &&
    (!rows.some(g => g.sdk70) || rows.length === 1)),
  reason: reason.nullable(), confirmation: z.string().min(1).max(4096).optional(),
});

// Project only the player's own controls. Never relay an arbitrary object from an upstream plugin.
export async function readGame35(fetched: Promise<unknown>) {
  const response = await firstAnswer({ fetched, budgetMs: 9000 });
  if (response === null) return null;
  const parsed = reply.safeParse(response);
  return parsed.success ? parsed.data : null;
}
