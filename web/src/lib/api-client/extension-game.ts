import { runtimeView40 } from "./runtime40";
import { z } from "zod/v4";
import { studioView37, type Sample37 } from "./studio37";
import { apiClient } from "./transport";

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

export type Game = z.infer<typeof game>;
export type GameEvent = z.infer<typeof event>;
export type GameReason = z.infer<typeof reason>;
export type GameCommand = {
  action: "join" | "leave" | "move" | "start" | "finish" | "podium";
  roundId?: string;
  samples?: [number, number, number][] | Sample37[];
  sceneId?: string;
  id: string;
  revision: number;
  sequence: number;
  subscriptionId: string | null;
  requestId: string;
  move?: number;
  values?: number[];
  roomVersion?: number;
  confirmation?: string;
};

export function gameRequestId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  return Array.from(bytes, (n, i) => ([4, 6, 8, 10].includes(i) ? "-" : "") + n.toString(16).padStart(2, "0")).join("");
}

// Only borrow immutable program bytes from the current account's in-memory
// query. Even when the code is unchanged, every fact and permission is fresh.
export function hydrateRuntimes(games: Game[], previous: readonly Game[]) {
  for (const game of games) {
    const next = game.runtime;
    if (!next?.unchanged) continue;
    const source = previous.find(g => g.joined && g.id === game.id && g.revision === game.revision &&
      g.sdk70 === game.sdk70 && g.app === game.app)?.runtime;
    if (!game.joined || !source?.js || source.unchanged ||
      source.platform?.fullstack !== next.platform?.fullstack || source.platform?.ui !== next.platform?.ui) throw new Error("Missing runtime revision");
    next.js = source.js;
    next.html = source.html;
    next.css = source.css;
    delete next.unchanged;
  }
  return games;
}

export async function gameRequest(accountId: string, command: GameCommand | { action: "list" } | {action:"open"; id:string; revision:number}, signal: AbortSignal,
  previous: readonly Game[] = []) {
  const hints = command.action === "list" || command.action === "move" || command.action === "open"
    ? previous.filter(g => g.joined && g.runtime?.js).slice(0, 4) : [];
  const knownRuntimes = hints.map(({ id, revision }) => ({ id, revision }));
  const { data } = await apiClient.post<unknown>("/me/extension-game", { ...command, accountId, ...(knownRuntimes.length && { knownRuntimes }) }, { signal, timeout: 12_000 });
  if (data === null) return null;
  const parsed = reply.safeParse(data);
  if (!parsed.success) throw new Error("Invalid game response");
  if (parsed.data.games.some(g => g.sdk70
    ? command.action === "list" || g.id !== command.id || g.revision !== command.revision
    : command.action === "open")) throw new Error("Stale app");
  hydrateRuntimes(parsed.data.games, hints);
  return parsed.data;
}
