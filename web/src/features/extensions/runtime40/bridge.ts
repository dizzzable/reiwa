// Protocol shared by the live player and the operator's isolated preview.
export type RuntimeApp = {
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

export type RuntimeProps = {
  app: RuntimeApp;
  locale: "ru" | "en";
  state: readonly number[];
  remaining: number;
  locked: boolean;
  moveCount?: number;
  sequence?: number;
  receivedAt?: number;
  onMove?: (move: number, values: number[]) => void;
};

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
