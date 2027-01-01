// Protocol shared by the live player and the operator's isolated preview.
export type PlatformView = {
  fullstack?: true;
  ui: "dom" | "hybrid" | "canvas";
  routes: readonly string[];
  readonly: readonly string[];
  shared: boolean;
  webhook: boolean;
};
export type PlatformRows = {rows: Record<string, number | boolean | string | null>[][]};
export type PlatformCall = {
  route: string; args: (string | number | boolean)[]; readonly: boolean; intervalMs: number;
};
export type PlatformProvider = (
  call: PlatformCall, signal: AbortSignal, deliver: (result: PlatformRows | null) => void,
) => Promise<void>;
export type RuntimeApp = {
  platform?: PlatformView;
  js: string;
  html: string;
  css: string;
  width: number;
  height: number;
  audio: boolean;
  surface: "2d" | "webgl2";
  inputs: readonly {min: number; max: number}[];
  inventoryValues?: readonly number[];
  room?: {id: number; version: number; values: readonly number[]} | null;
  serverNow?: number;
  lastMoveAt?: number | null;
};

export type RequestResult90 = { form:string; state:"accepted"|"declined"|"withdrawn" };
export type RuntimeProps = {
  receiptPortRef?: {current: ((result: RequestResult90) => void) | null};
  app: RuntimeApp;
  locale: "ru" | "en";
  state: readonly number[];
  remaining: number;
  locked: boolean;
  moveCount?: number;
  paidMoves?: readonly number[];
  initialRoute?: string;
  application?: boolean;
  onReadyChange?: (ready: boolean) => void;
  sequence?: number;
  receivedAt?: number;
  onMove?: (move: number, values: number[]) => void;
  onPlatform?: PlatformProvider;
};

// Shared across every mounted guest in this document. The BFF also enforces
// a per-account quota across browser tabs and a server-wide stream budget.
let liveWatches = 0;
const workers = new Set<symbol>();
export function acquireRuntime(id: symbol) {
  if (workers.has(id)) return true;
  if (workers.size >= 2) return false;
  workers.add(id);
  return true;
}
export function releaseRuntime(id: symbol) { workers.delete(id); }

export function safeRoute70(value?: string) {
  return typeof value === "string" && /^\/[A-Za-z0-9_/-]{0,95}$/.test(value) && !value.includes("//") ? value : "/";
}

// Keep host authority (account, installation and revision) in a closure. The
// frame may choose only a declared route and up to eight scalar arguments.
export function platformBridge(port: MessagePort, props: () => RuntimeProps) {
  const pending = new Map<number, AbortController>();
  const watches = new Set<number>();
  let times: number[] = [];
  function stop(ticket: number) {
    pending.get(ticket)?.abort();
    pending.delete(ticket);
    if (watches.delete(ticket)) liveWatches--;
  }
  function request(data: Record<string, unknown>) {
    const {type,ticket,route,args,intervalMs,stamp} = data;
    if (typeof ticket !== "number" || !Number.isSafeInteger(ticket) || ticket <= 0) return;
    if (type === "cancel") return stop(ticket);
    if (type !== "api" || pending.has(ticket)) return;
    const reply = (result: PlatformRows | null, done: boolean) =>
      port.postMessage({type:"delivery", value:{ticket,result,done}});
    const p = props();
    const app = p.app.platform;
    const reading = typeof route === "string" && !!app?.readonly.includes(route);
    const now = performance.now();
    times = times.filter(at => now - at < 10_000);
    if (!app || !p.onPlatform || document.hidden || !navigator.onLine || times.length >= 10 ||
      typeof route !== "string" || !app.routes.includes(route) || stamp !== snapshot(p).stamp ||
      typeof intervalMs !== "number" || !Number.isInteger(intervalMs) ||
      (intervalMs !== 0 && (!reading || intervalMs < 8_000 || intervalMs > 60_000 || liveWatches >= 3)) ||
      pending.size >= 6 || (!reading && p.locked) ||
      !Array.isArray(args) || args.length > 8 || !args.every(v =>
        typeof v === "boolean" || (typeof v === "string" && v.length <= 256 && !v.includes("\0") &&
        !/[\uD800-\uDFFF]/u.test(v)) || (typeof v === "number" && Number.isInteger(v) &&
        v >= -2147483648 && v <= 2147483647))) return reply(null,true);
    times.push(now);
    const controller = new AbortController();
    pending.set(ticket,controller);
    if (intervalMs) { watches.add(ticket); liveWatches++; }
    const deliver = (result: PlatformRows | null) => {
      if (pending.get(ticket) !== controller || controller.signal.aborted) return;
      const current = props().app.platform;
      const allowed = current?.routes.includes(route) && (!reading || current.readonly.includes(route));
      const done = !intervalMs || !result || !allowed;
      reply(allowed ? result : null, done);
      if (done) stop(ticket);
    };
    void p.onPlatform({route,args,readonly:reading,intervalMs}, controller.signal, deliver)
      .then(() => deliver(null), () => deliver(null));
  }
  return {request, close: () => { for (const ticket of pending.keys()) stop(ticket); }};
}

// Only resolved colours, never the document's stylesheets or arbitrary CSS
// custom property contents. The same renderer runs in both branded hosts.
export function preferences(frame: HTMLIFrameElement) {
  const probe = document.createElement("span");
  probe.style.position = "absolute";
  probe.style.visibility = "hidden";
  frame.parentElement?.append(probe);
  const color = (value: string) => {
    probe.style.color = value;
    return getComputedStyle(probe).color;
  };
  const theme = {
    accent: color("var(--brand-primary,var(--primary,Highlight))"),
    accentText: color("var(--brand-primary-fg,var(--primary-foreground,HighlightText))"),
    text: color("var(--brand-foreground,var(--foreground,CanvasText))"),
    muted: color("var(--brand-muted-foreground,var(--muted-foreground,GrayText))"),
    surface: color("var(--brand-bg-secondary,var(--card,var(--color-surface,Canvas)))"),
  };
  probe.remove();
  return {theme, reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches};
}

export function snapshot(p: RuntimeProps, elapsed = 0) {
  const {room, inventoryValues = [], lastMoveAt = null, serverNow = 0} = p.app;
  const shared = room ? {id: room.id, version: room.version, values: room.values.slice(0, 8)} : null;
  return {
    locale: p.locale, state: p.state.slice(0, 3), remaining: p.remaining,
    inventoryValues: inventoryValues.slice(0, 16), room: shared, serverNow: serverNow + Math.max(0, Math.floor(elapsed)), lastMoveAt,
    locked: p.locked || p.remaining <= 0,
    ...(p.app.platform && {busy:p.locked}),
    stamp: JSON.stringify([p.sequence, p.remaining, shared?.id, shared?.version, lastMoveAt]),
  };
}

// Validate the envelope again in the parent, including fresh turn and room
// revisions. Only the host constructs an authenticated command.
export function readMove(data: unknown, p: RuntimeProps) {
  if (!data || typeof data !== "object" || p.locked || p.remaining <= 0) return null;
  const {type, stamp, index, values} = data as Record<string, unknown>;
  if (type !== "move" || stamp !== snapshot(p).stamp ||
    typeof index !== "number" || !Number.isSafeInteger(index) || index < 1 || index > Math.min(8, p.moveCount ?? 8) ||
    !Array.isArray(values) || values.length !== p.app.inputs.length || values.length > 8) return null;
  for (let i = 0; i < values.length; i++) {
    const {min, max} = p.app.inputs[i];
    if (!Number.isSafeInteger(values[i]) || values[i] < min || values[i] > max) return null;
  }
  return {index, values: values as number[]};
}

export function playTone(context: AudioContext, hz: unknown, ms: unknown) {
  if (context.state !== "running" || typeof hz !== "number" || typeof ms !== "number" ||
    !(hz >= 80 && hz <= 1800 && ms >= 10 && ms <= 250)) return;
  const source = context.createOscillator();
  const gain = context.createGain();
  const start = context.currentTime;
  source.frequency.value = hz;
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(0.06, start + 0.005);
  gain.gain.linearRampToValueAtTime(0, start + ms / 1_000);
  source.connect(gain).connect(context.destination);
  source.start(start);
  source.stop(start + ms / 1_000);
}
