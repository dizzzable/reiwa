// Canonical SDK 3.7 schema and replay. No DOM, network, guest code, clocks or ambient randomness.
import { z } from 'zod/v4';

const int = (min: number, max: number) => z.int().min(min).max(max);
const id = z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/);
const text = (max: number) => z.string().min(1).max(max).regex(/^(?=.*\S)[^\p{Cc}\u202a-\u202e\u2066-\u2069]+$/u)
  .refine(value => !/[\uD800-\uDFFF]/u.test(value));
const label = (n: number) => z.strictObject({ ru: text(n), en: text(n) });
const unique = (rows: { id: string }[]) => new Set(rows.map(row => row.id)).size === rows.length;
const point = int(0, 1000);
const ms = int(0, 180000);
export const sample37 = z.tuple([point, point, point, point, ms, ms]);
export type Sample37 = z.infer<typeof sample37>;
const sprite37 = z.strictObject({
  id, fps: int(1, 24),
  frames: z.array(z.array(z.string().regex(/^[.1-9a-f]{1,32}$/)).min(1).max(32)).min(1).max(8),
}).refine(({ frames }) => frames.every(frame => frame.length === frames[0]?.length &&
  frame.every(row => row.length === frames[0]?.[0]?.length) && frame.some(row => /[^.]/.test(row))));
export type Sprite37 = z.infer<typeof sprite37>;
const object37 = z.strictObject({
  id, kind: z.enum(['target','hazard','decoration','wall']), shape: z.enum(['circle','box']),
  x: point, y: point, w: int(10,1000), h: int(10,1000),
  vx: int(-1500,1500), vy: int(-1500,1500), fromMs: ms, toMs: ms, points: int(0,5000),
  sprite: id.optional(), tone: z.enum(['accent','ink','text','surface']),
  motion: z.enum(['none','pulse','spin','float']),
}).refine(o => o.fromMs < o.toMs && (o.shape !== 'circle' || o.w === o.h));
export type Object37 = z.infer<typeof object37>;
const scene37 = z.strictObject({
  id, title: label(64), seconds: int(5,180), shots: int(1,200), intervalMs: int(100,5000), goal: int(1,1000000),
  gesture: z.enum(['tap','swipe','hold','launch']), holdMs: int(100,2500),
  gravity: int(-2000,2000), bounce: int(0,100), wind: int(-1000,1000),
  objects: z.array(object37).min(1).max(40).refine(unique),
}).refine(s => s.shots * Math.max(s.intervalMs, s.gesture === 'hold' ? s.holdMs : 0) <= s.seconds * 1000 &&
  s.objects.every(o => o.fromMs < s.seconds * 1000) && s.objects.some(o => o.kind === 'target' && o.points > 0));
export type Scene37 = z.infer<typeof scene37>;
export const studio37 = z.strictObject({
  sprites: z.array(sprite37).max(16).refine(unique),
  scenes: z.array(scene37).min(1).max(8).refine(unique),
  tournament: z.strictObject({
    days: int(1,90), scoring: z.enum(['best','sum']), prizes: z.array(int(1,16)).min(1).max(10),
    startsOn: z.iso.date().refine(value => value >= '1970-01-01').optional(),
    sceneIds: z.array(id).min(1).max(8).refine(ids => new Set(ids).size === ids.length).optional(),
  }).optional(),
}).refine(studio => studio.scenes.every(s => s.objects.every(o => !o.sprite || studio.sprites.some(t => t.id === o.sprite))) &&
  (!studio.tournament?.sceneIds || studio.tournament.sceneIds.every(key => studio.scenes.some(s => s.id === key))) &&
  new TextEncoder().encode(JSON.stringify(studio)).length <= 262144);
export type Studio37 = z.infer<typeof studio37>;

export function seasonWindow37(league: NonNullable<Studio37['tournament']>, nowMs: number) {
  const origin = league.startsOn ? Date.parse(league.startsOn + 'T00:00:00Z') : 0;
  const period = league.days * 86400000;
  const index = Math.floor((nowMs - origin) / period);
  const start = origin + Math.max(0,index) * period;
  return { index, start, end: start + period, active: index >= 0 };
}

export const studioView37 = z.strictObject({
  serverNow: int(0,Number.MAX_SAFE_INTEGER).optional(),
  config: studio37,
  round: z.strictObject({ id: z.uuid(), sceneId: id, seed: int(1,2147483647),
    start: int(0,Number.MAX_SAFE_INTEGER), deadline: int(0,Number.MAX_SAFE_INTEGER), serverNow: int(0,Number.MAX_SAFE_INTEGER) }).nullable(),
  lastScore: int(0,1000000).nullable(), rank: int(1,10).nullable(),
  standings: z.array(z.strictObject({ rank: int(1,10), score: int(0,90000000000), self: z.boolean() })).max(10),
  prizeLabels: z.array(label(120)).max(10).optional(),
}).refine(({ config, round, rank, prizeLabels }) => {
  const prizes = config.tournament?.prizes.length ?? 0;
  if ((rank && rank > prizes) || (prizeLabels && prizeLabels.length !== prizes)) return false;
  if (!round) return true;
  const scene = config.scenes.find(s => s.id === round.sceneId);
  return !!scene && round.start <= round.serverNow && round.deadline === round.start + scene.seconds * 1000;
});
export type StudioView37 = z.infer<typeof studioView37>;

// Triangle waves keep positions on the board without cross-engine trigonometry.
function mirror(value: number, range: number) {
  return range ? range - Math.abs(((value % (2 * range)) + 2 * range) % (2 * range) - range) : 0;
}
function axis37(start: number, size: number, speed: number, at: number) {
  const half = size / 2;
  const origin = Math.max(half, Math.min(1000 - half, start));
  return half + mirror(origin - half + speed * at / 1000, 1000 - size);
}
export function position37(item: Object37, atMs: number, seed: number) {
  const time = Math.max(0, atMs - item.fromMs);
  const phase = seed % 1200;
  const bob = item.motion === 'float' ? (mirror(time + phase, 900) - 450) / 25 : 0;
  return {
    x: axis37(item.x, item.w, item.vx, time + phase),
    y: axis37(item.y + bob, item.h, item.vy, time + phase),
    visible: atMs >= item.fromMs && atMs < item.toMs,
  };
}

type Point37 = { x: number; y: number };
type Hit37 = { delta: number; id: string | null; path: Point37[] };
function validGesture(s: Scene37, sample: Sample37) {
  const [x,y,u,v,a,b] = sample;
  const duration = b - a;
  const distance = (x-u)**2 + (y-v)**2;
  if (b > s.seconds * 1000 || duration < 0) return false;
  if (s.gesture === 'hold') return duration >= s.holdMs && duration <= s.holdMs + 2000 && distance <= 2500;
  if (s.gesture === 'tap') return distance <= 2500 && duration <= 700;
  return distance >= 1600 && duration >= 30 && duration <= 2000;
}

// Continuous segment vs. expanded target. Return first contact and its surface normal.
// Relative motion is taken into account for moving targets and moving walls.
function contact(o: Object37, a: Point37, b: Point37, t0: number, t1: number, seed: number, radius: number) {
  if (o.kind === 'decoration' || t1 < o.fromMs || t0 >= o.toMs) return null;
  // Clip before intersecting: a target can appear around a swipe already inside its bounds.
  const from = Math.max(t0, o.fromMs), until = Math.min(t1, o.toMs);
  const lo = from === t0 ? 0 : (from-t0)/(t1-t0);
  const hi = until === t1 ? 1 : (until-t0)/(t1-t0);
  const start = position37(o,from,seed), end = until === from ? start : position37(o,until,seed);
  const x = (lo ? a.x + (b.x-a.x)*lo : a.x) - start.x;
  const y = (lo ? a.y + (b.y-a.y)*lo : a.y) - start.y;
  const dx = (hi === 1 ? b.x : a.x + (b.x-a.x)*hi) - end.x - x;
  const dy = (hi === 1 ? b.y : a.y + (b.y-a.y)*hi) - end.y - y;
  const w = o.w/2 + radius, h = o.h/2 + radius;
  let time = 0, nx = 0, ny = 0;
  if (o.shape === 'circle') {
    const k = dx*dx + dy*dy, m = x*dx + y*dy, d = x*x + y*y - w*w;
    if (d > 0) {
      const disc = m*m - k*d;
      if (!k || disc < 0 || m >= 0) return null;
      time = (-m - Math.sqrt(disc))/k;
    }
    const px = x + dx*time, py = y + dy*time;
    const length = Math.sqrt(px*px + py*py);
    nx = length ? px/length : 0;
    ny = length ? py/length : -1;
  } else {
    let exit = 1;
    for (const horizontal of [true,false]) {
      const p = horizontal ? x : y, step = horizontal ? dx : dy, limit = horizontal ? w : h;
      if (!step) {
        if (Math.abs(p) > limit) return null;
        continue;
      }
      const near = (-Math.sign(step)*limit - p)/step;
      exit = Math.min(exit, (Math.sign(step)*limit - p)/step);
      if (near >= time) {
        time = near;
        nx = horizontal ? -Math.sign(step) : 0;
        ny = horizontal ? 0 : -Math.sign(step);
      }
      if (exit < time) return null;
    }
  }
  if (time > 1 || from + time*(until-from) >= o.toMs) return null;
  // Compare contacts and draw the impact in the original step's coordinate system.
  return { time: lo + time*(hi-lo), nx, ny, o };
}

function firstContact(s: Scene37, a: Point37, b: Point37, t0: number, t1: number, seed: number, radius: number) {
  let first: ReturnType<typeof contact> = null;
  for (const o of s.objects) {
    const hit = contact(o,a,b,t0,t1,seed,radius);
    if (!hit) continue;
    if (!first || hit.time < first.time || (hit.time === first.time && o.kind !== 'target')) first = hit;
  }
  return first;
}

export function shot37(scene: Scene37, sample: Sample37, seed: number): Hit37 | null {
  if (!sample37.safeParse(sample).success || !validGesture(scene,sample)) return null;
  const [x,y,u,v,start,release] = sample;
  const path = [{x,y}];
  const result = (o?: Object37) => ({
    delta: !o || o.kind === 'wall' ? 0 : o.kind === 'hazard' ? -o.points : o.points,
    id: o?.id ?? null, path,
  });
  const point = scene.gesture === 'tap' || scene.gesture === 'hold';
  if (point) {
    path.push({x:u,y:v});
    return result(firstContact(scene,path[1],path[1],release,release,seed,0)?.o);
  }
  const launch = scene.gesture === 'launch';
  let vx = 2*(u-x), vy = 2*(v-y), a = path[0];
  const first = launch ? release : start;
  const last = launch ? Math.min(first + 2000, scene.seconds * 1000) : release;
  for (let t = first; t < last; t += 10) {
    const to = Math.min(last,t+10), dt = (to-t)/1000;
    let b: Point37;
    if (launch) {
      b = { x:a.x + vx*dt + .5*scene.wind*dt*dt, y:a.y + vy*dt + .5*scene.gravity*dt*dt };
      vx += scene.wind*dt;
      vy += scene.gravity*dt;
    } else {
      const p = (to-start)/(release-start);
      b = { x:x + p*(u-x), y:y + p*(v-y) };
    }
    const hit = firstContact(scene,a,b,t,to,seed,launch ? 10 : 0);
    if (hit) {
      const impact = { x:a.x+(b.x-a.x)*hit.time, y:a.y+(b.y-a.y)*hit.time };
      path.push(impact);
      if (!launch || hit.o.kind !== 'wall' || !scene.bounce) return result(hit.o);
      const dot = vx*hit.nx + vy*hit.ny;
      if (dot >= 0) return result(hit.o);
      vx -= (1 + scene.bounce / 100)*dot*hit.nx;
      vy -= (1 + scene.bounce / 100)*dot*hit.ny;
      a = { x:impact.x+hit.nx*.01, y:impact.y+hit.ny*.01 };
      continue;
    }
    if (launch && (b.x < 10 || b.x > 990 || b.y < 10 || b.y > 990)) {
      if (!scene.bounce) { path.push(b); return result(); }
      if (b.x < 10 || b.x > 990) vx *= -scene.bounce/100;
      if (b.y < 10 || b.y > 990) vy *= -scene.bounce/100;
      b.x = Math.min(990,Math.max(10,b.x));
      b.y = Math.min(990,Math.max(10,b.y));
    }
    path.push(b);
    a = b;
  }
  return result();
}

// A shared iterator lets the API yield between bounded groups of collision checks.
// Browser playback and the offline Kit use the same path synchronously.
function* replaySteps37(scene: Scene37, samples: Sample37[], elapsed: number, seed: number) {
  if (!Number.isSafeInteger(elapsed) || elapsed < 0 || elapsed > scene.seconds*1000 + 3000 ||
      !Number.isInteger(seed) || seed < 1 || seed > 2147483647 || !Array.isArray(samples) ||
      samples.length !== scene.shots) return null;
  let score = 0, hits = 0, run = 0, streak = 0, previous = -scene.intervalMs, work = 0;
  for (const sample of samples) {
    if (!Array.isArray(sample) || sample[4] < previous || sample[5] < previous + scene.intervalMs || sample[5] > elapsed) return null;
    const shot = shot37(scene,sample,seed);
    if (!shot) return null;
    score = Math.max(0,score + shot.delta);
    if (shot.delta > 0) { hits++; run++; streak = Math.max(streak,run); }
    else run = 0;
    previous = sample[5];
    work += scene.objects.length * shot.path.length;
    if (work >= 16000) { yield; work = 0; }
  }
  return { score, hits, streak, elapsed: previous };
}

export function replay37(scene: Scene37, samples: Sample37[], elapsed: number, seed: number) {
  const replay = replaySteps37(scene,samples,elapsed,seed);
  for (;;) {
    const step = replay.next();
    if (step.done) return step.value;
  }
}

export async function replayCooperative37(scene: Scene37, samples: Sample37[], elapsed: number, seed: number,
  yieldNow: () => Promise<void>): Promise<ReturnType<typeof replay37>> {
  const replay = replaySteps37(scene,samples,elapsed,seed);
  for (;;) {
    const step = replay.next();
    if (step.done) return step.value;
    await yieldNow();
  }
}
