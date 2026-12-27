import { useLayoutEffect, useRef } from 'react';
import { effectColor, type Selection } from './selection';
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

// One canvas, texture and observer set per transition. Changing the playhead,
// the server decision or the preview controls must not expose the real card
// between two frames. The independent lifecycle clock owns all callbacks.
export function MotionLayer({ selection, kind, primary, frame, refreshKey, active, preview = false }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const current = useRef({ frame, selection });
  const refresh = useRef<((recapture: boolean) => void) | null>(null);
  const { effect, index, quality, reduced } = selection;

  useLayoutEffect(() => {
    current.current = { frame, selection };
  }, [frame, selection]);
  useLayoutEffect(() => {
    // When the real pending card moves to docking, read its new content.
    // Preview scrubbing and a DELETE result change only the progress.
    refresh.current?.(!preview && kind === 'create');
  }, [refreshKey, kind, preview, selection]);

  useLayoutEffect(() => {
    const canvas = ref.current;
    const target = canvas?.previousElementSibling;
    if (!active || !canvas || !(target instanceof HTMLElement) || index < 0 || reduced) return;
    const view =
      target.querySelector<HTMLElement>('[data-subscription-card-artwork],[data-preview-card-artwork]') ??
      target;
    let stale = false,
      raf = 0,
      seen = true,
      last = -Infinity,
      slow = 0;
    let face: HTMLCanvasElement | null = null;
    let budget =
      quality === 'eco' ||
      (quality === 'auto' &&
        ((navigator.hardwareConcurrency || 8) <= 4 ||
          ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8) <= 4));
    let draw: ((t: number) => void) | undefined;
    const previous = target.style.opacity;
    // Until the chunks arrive, reveal only a new card. The browser finishes
    // this fade even if a request stalls. Never rewind a visible card.
    const creating = !preview && kind === 'create';
    const initialProgress = creating ? current.current.frame().progress : 0;
    const intro =
      creating && initialProgress < 0.55
        ? target.animate?.([{ opacity: 0 }, { opacity: 0, offset: 0.12 }, { opacity: 1 }], {
            duration: Math.min(1400, current.current.selection.durationMs * 0.8),
            delay: -initialProgress * current.current.selection.durationMs,
            easing: 'ease-in',
            fill: 'both',
          })
        : undefined;
    let firstPaint = true,
      initialOpacity = 0,
      started = 0;
    const release = () => {
      intro?.cancel();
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
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      return true;
    };
    const schedule = () => {
      if (stale || !seen || document.hidden || !draw || raf) return;
      raf = requestAnimationFrame(draw);
    };
    refresh.current = (recapture) => {
      if (recapture) face = null;
      last = -Infinity;
      schedule();
    };
    const visibility = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      last = -Infinity;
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
    // A logo may load after the first frame. Watch only the local card, and
    // ignore style updates on the wrapper made by the compositor itself.
    const invalidate = () => {
      face = null;
      schedule();
    };
    const observerTheme =
      preview && typeof MutationObserver !== 'undefined'
        ? new MutationObserver((changes) => {
            if (
              changes.some(
                (change) =>
                  change.target !== target &&
                  (change.type !== 'attributes' ||
                    change.attributeName === 'src' ||
                    (change.target instanceof HTMLElement &&
                      (change.target === view || change.target.hasAttribute('data-preview-card-layer')))),
              )
            )
              invalidate();
          })
        : null;
    observerTheme?.observe(target, {
      attributes: true,
      attributeFilter: ['class', 'style', 'src'],
      childList: true,
      characterData: true,
      subtree: true,
    });
    target.addEventListener('load', invalidate, true);
    document.addEventListener('visibilitychange', visibility);
    void Promise.all([import('./engine'), import('./texture')])
      .then(([engine, texture]) => {
        if (stale) return;
        draw = (t: number) => {
          raf = 0;
          if (stale || !seen || document.hidden) return;
          const { frame: read, selection: settings } = current.current;
          const { progress, settled } = read();
          if (firstPaint && creating && (progress >= 0.55 || intro?.playState === 'finished')) {
            draw = undefined;
            return;
          }
          // Follow 60/90/120 Hz natively. Avoid a 14 ms threshold which
          // skips every other 90 Hz frame and every third 144 Hz frame.
          if (!settled && t - last < (budget ? 31 : quality === 'auto' ? 7.5 : 0)) {
            schedule();
            return;
          }
          last = t;
          const start = performance.now();
          try {
            const edge = kind === 'create' ? 1 - progress : progress;
            if (edge <= 0) release();
            else {
              if (!face && resize()) face = texture.paintSurface(view, primary);
              if (!face) {
                release();
                return;
              }
              if (firstPaint && intro) {
                initialOpacity = Number(getComputedStyle(target).opacity);
                started = t;
                intro.cancel();
              }
              firstPaint = false;
              const blend = Math.min(1, edge * 8, 1 - initialOpacity * Math.max(0, 1 - (t - started) / 160));
              engine.paint(
                canvas,
                { ...settings, color: effectColor(settings.color, primary) },
                progress,
                face,
                budget,
              );
              const opacity = String(blend);
              if (canvas.style.opacity !== opacity) canvas.style.opacity = opacity;
              const source = String(1 - blend);
              if (target.style.opacity !== source) target.style.opacity = source;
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
      refresh.current = null;
      if (raf) cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', visibility);
      observer?.disconnect();
      resizeObserver?.disconnect();
      target.removeEventListener('load', invalidate, true);
      observerTheme?.disconnect();
      release();
      face = null;
      canvas.width = 1;
      canvas.height = 1;
    };
  }, [active, kind, primary, index, quality, reduced, preview]);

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
