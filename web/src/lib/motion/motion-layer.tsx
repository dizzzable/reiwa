import { useEffect, useRef } from 'react';
import { accentColor, type Selection } from './selection';
import type { MotionKind } from '../motion-studio';

export type Frame = { progress: number; settled: boolean };
interface Props {
  selection: Selection;
  kind: MotionKind;
  primary: string;
  frame: () => Frame;
  refreshKey: string;
  active: boolean;
  preview?: boolean;
}

// The visual overlay owns no timers that can commit a purchase or a removal.
// Its only sibling is the real card (or a static operator preview).
export function MotionLayer({ selection, kind, primary, frame, refreshKey, active, preview = false }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const getFrame = useRef(frame);
  useEffect(() => {
    getFrame.current = frame;
  }, [frame]);
  const { effect, index, color, quality, intensity, particles, glow, durationMs, reduced } = selection;
  useEffect(() => {
    const canvas = ref.current;
    const target = canvas?.previousElementSibling;
    if (!active || !canvas || !(target instanceof HTMLElement) || index < 0 || reduced) return;
    const view =
      target.querySelector<HTMLElement>('[data-subscription-card-artwork],[data-preview-card-artwork]') ??
      target;
    let stale = false,
      raf = 0,
      seen = true,
      last = -Infinity;
    let face: HTMLCanvasElement | null = null;
    const eco =
      quality === 'eco' ||
      (quality === 'auto' &&
        ((navigator.hardwareConcurrency || 8) <= 4 ||
          ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8) <= 4));
    let budget = eco,
      slow = 0;
    const previous = target.style.opacity;
    const release = () => {
      canvas.style.opacity = '0';
      target.style.opacity = previous;
    };
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, budget ? 1 : quality === 'high' ? 2 : 1.55);
      const w = target.offsetWidth,
        h = target.offsetHeight;
      if (!w || !h) return false;
      const width = Math.min(1460, Math.round(w * 1.36 * dpr)),
        height = Math.min(810, Math.round(h * 1.5 * dpr));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
        face = null;
      }
      return true;
    };
    let draw: ((t: number) => void) | undefined;
    const schedule = () => {
      if (stale || !seen || document.hidden || !draw || raf) return;
      raf = requestAnimationFrame(draw);
    };
    const visibility = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      schedule();
    };
    const resizeObserver =
      typeof ResizeObserver === 'undefined'
        ? undefined
        : new ResizeObserver(() => {
            face = null;
            schedule();
          });
    resizeObserver?.observe(target);
    const observer =
      typeof IntersectionObserver === 'undefined'
        ? undefined
        : new IntersectionObserver((entries) => {
            seen = entries.some((e) => e.isIntersecting);
            visibility();
          });
    observer?.observe(target);
    document.addEventListener('visibilitychange', visibility);
    void Promise.all([import('./engine'), import('./texture')])
      .then(([engine, texture]) => {
        if (stale) return;
        const params = { ...selection, color: accentColor(color, primary) };
        draw = (t: number) => {
          raf = 0;
          if (stale || !seen || document.hidden) return;
          const { progress, settled } = getFrame.current();
          if (!settled && t - last < (budget ? 31 : 14)) {
            schedule();
            return;
          }
          last = t;
          const start = performance.now();
          try {
            if (!face && resize()) face = texture.paintSurface(view, primary);
            if (!face) {
              release();
              return;
            }
            const edge = kind === 'create' ? 1 - progress : progress;
            // Return the live layers at the intact end. No permanent screenshot.
            if (edge <= 0) {
              release();
            } else {
              const blend = Math.min(1, edge * 8);
              engine.paint(canvas, params, progress, face, budget);
              canvas.style.opacity = String(blend);
              target.style.opacity = String(1 - blend);
            }
            if (!budget && quality === 'auto' && performance.now() - start > 14 && ++slow >= 4) {
              budget = true;
              face = null;
            }
            if (!settled) schedule();
          } catch {
            release();
          }
        };
        schedule();
      })
      .catch(() => {
        if (!stale) release();
      });
    return () => {
      stale = true;
      if (raf) cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', visibility);
      observer?.disconnect();
      resizeObserver?.disconnect();
      release();
      face = null;
      canvas.width = 1;
      canvas.height = 1;
    };
  }, [
    active,
    kind,
    primary,
    refreshKey,
    selection,
    effect,
    index,
    color,
    quality,
    intensity,
    particles,
    glow,
    durationMs,
    reduced,
    preview,
  ]);
  return (
    <canvas
      aria-hidden="true"
      ref={ref}
      data-motion-effect={effect}
      style={{
        pointerEvents: 'none',
        position: 'absolute',
        top: '-25%',
        left: '-18%',
        width: '136%',
        height: '150%',
        opacity: 0,
        zIndex: 32,
      }}
    />
  );
}
