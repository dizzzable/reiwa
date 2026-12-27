import {
  creationEffects,
  removalEffects,
  defaultTrack,
  isMotionStudio,
  type MotionStudio,
  type MotionTrack,
  type MotionKind,
  type Origin,
  type EffectId,
} from '../motion-studio';

export interface MotionContext {
  kind: MotionKind;
  origin: Origin;
  mobile: boolean;
  planId?: string | number | null;
  seed: string;
}

export interface Selection extends MotionTrack {
  effect: EffectId;
  index: number;
  reduced: boolean;
  haptics: boolean;
  quality: MotionStudio['quality'];
}

export const palette = ['#5DE2D9', '#72A8FF', '#B293FF', '#FF88B2', '#FFB470', '#F3F8FC'];
const timings = [
  5600, 2500, 2400, 2200, 2200, 2800, 2400, 2500, 1800, 1900, 2700, 2400, 1800, 2300, 800, 3350, 2500, 2500,
  1900, 2700, 1400, 2100, 2400, 2500, 2700, 2100, 1700, 2300, 2700, 700, 1900, 1800, 2600, 2100, 1800, 2100,
  1600, 2300, 1200, 2200,
];

export function effectIndex(kind: MotionKind, id: EffectId) {
  const remove = kind === 'remove';
  const catalog: readonly string[] = remove ? removalEffects : creationEffects;
  const pos = catalog.indexOf(id);
  if (pos < 0) return -1;
  return pos < 15 ? pos + (remove ? 15 : 0) : pos + (remove ? 20 : 15);
}

export function motionSelection(value: unknown, ctx: MotionContext): Selection {
  const settings = isMotionStudio(value) ? value : undefined;
  const rule = settings?.rules.find(
    (r) =>
      r.kind === ctx.kind &&
      (r.device === 'any' || (r.device === 'mobile') === ctx.mobile) &&
      (!r.planId || r.planId === String(ctx.planId ?? '')) &&
      (r.origin === 'any' || r.origin === ctx.origin),
  );
  const track = rule?.track ?? settings?.[ctx.kind] ?? defaultTrack();
  // Stable per operation, even across a remount. No account data is persisted here.
  let seed = 0;
  for (const char of ctx.seed) seed = (Math.imul(seed, 31) + char.charCodeAt(0)) >>> 0;
  const effect = track.effects[seed % track.effects.length] ?? 'classic';
  const index = effectIndex(ctx.kind, effect);
  return {
    ...track,
    effect,
    index,
    durationMs: track.durationMs || timings[index] || 0,
    reduced: settings?.reduced ?? false,
    quality: settings?.quality ?? 'auto',
    haptics: settings?.haptics ?? false,
  };
}

export function mobileDisplay() {
  return (
    typeof window !== 'undefined' && !!window.matchMedia?.('(max-width: 767px), (pointer: coarse)')?.matches
  );
}

// Canvas accepts RGBA, while the HTML color picker only accepts opaque RGB.
export function effectColor(color: string, primary: string): string {
  const hex = (color === 'theme' ? primary : color).trim();
  if (/^#(?:[a-f0-9]{6}|[a-f0-9]{8})$/i.test(hex)) return hex;
  if (/^#[a-f0-9]{3,4}$/i.test(hex)) return '#' + Array.from(hex.slice(1), (v) => v + v).join('');
  return '#5DE2D9';
}

export function accentColor(color: string, primary: string): string {
  return effectColor(color, primary).slice(0, 7);
}

export function pulse(enabled: boolean): void {
  if (!enabled || typeof navigator === 'undefined' || typeof window === 'undefined' || document.hidden)
    return;
  try {
    const tg = (
      window as Window & {
        Telegram?: { WebApp?: { HapticFeedback?: { impactOccurred?: (kind: string) => void } } };
      }
    ).Telegram?.WebApp;
    if (tg?.HapticFeedback?.impactOccurred) tg.HapticFeedback.impactOccurred('light');
    else navigator.vibrate?.(16);
  } catch {
    /* Optional on browsers and older Mini App hosts. */
  }
}
