// @vitest-environment jsdom
import { act } from 'react';
import { effectColor, accentColor } from '@/lib/motion/selection';
import { paintSurface } from '@/lib/motion/texture';
import { useMotionPreference } from '@/lib/motion/use-motion-preference';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import {
  defaultStudio,
  defaultTrack,
  creationEffects,
  removalEffects,
  isMotionStudio,
} from '@/lib/motion-studio';
import { motionSelection, effectIndex } from '@/lib/motion/selection';
import { SubscriptionCreationMotion } from '@/features/dashboard/components/subscription-creation-motion';
import { SubscriptionDeletionMotion } from '@/features/dashboard/components/subscription-deletion-motion';
import { resolveSubscriptionCardVisual } from '@/features/dashboard/components/subscription-card-visual';
import { DEFAULT_BRANDING } from '@/types/branding';
import type { Subscription } from '@/types/api';
vi.mock('@/features/dashboard/components/subscription-card', () => ({ SubscriptionCardContent: () => null }));
vi.mock('@/features/dashboard/components/subscription-card-frame', () => ({
  SubscriptionCardFrame: () => <div />,
}));
vi.mock('motion/react', () => ({ useReducedMotion: () => false, motion: { div: 'div' } }));
const ctx = { kind: 'create', mobile: true, origin: 'purchase', seed: 'payment-A', planId: 'one' } as const;
it('uses a distinct renderer for every animation and falls back on a malformed config', () => {
  const ids = [
    ...creationEffects.map((id) => effectIndex('create', id)),
    ...removalEffects.map((id) => effectIndex('remove', id)),
  ];
  expect(ids.sort((a, b) => a - b)).toEqual(Array.from({ length: 40 }, (_, i) => i));
  expect(motionSelection(undefined, ctx).effect).toBe('classic');
  expect(motionSelection({ ...defaultStudio(), create: { effects: ['none'] } }, ctx).effect).toBe('classic');
});
it('first match wins, device and plan constraints combine, pool choice is stable', () => {
  const value = defaultStudio();
  value.rules = [
    {
      kind: 'create',
      origin: 'purchase',
      device: 'mobile',
      planId: 'one',
      track: { ...defaultTrack(), effects: ['particles', 'iris'] },
    },
    {
      kind: 'create',
      origin: 'any',
      device: 'mobile',
      planId: '',
      track: { ...defaultTrack(), effects: ['hologram'] },
    },
  ];
  expect(isMotionStudio(value)).toBe(true);
  const result = motionSelection(value, ctx);
  expect(['particles', 'iris']).toContain(result.effect);
  expect(motionSelection(value, ctx)).toEqual(result);
  expect(motionSelection(value, { ...ctx, seed: 'payment-B' }).effect).not.toBe(result.effect);
  expect(motionSelection(value, { ...ctx, mobile: false }).effect).toBe('classic');
  expect(motionSelection(value, { ...ctx, planId: 'two' }).effect).toBe('hologram');
  expect(motionSelection(value, { ...ctx, origin: 'trial' }).effect).toBe('hologram');
  expect(motionSelection(value, { ...ctx, kind: 'remove' }).effect).toBe('classic');
});
it.each(['classic', 'iris', 'none'] as const)('creation %s waits for both server and exact row', (effect) => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers({ now: 0 });
  const root = createRoot(document.createElement('div')),
    complete = vi.fn(),
    row = { id: 'a' } as Subscription;
  const value = defaultStudio();
  value.create = { ...defaultTrack(), effects: [effect], durationMs: 700 };
  const selection = motionSelection(value, ctx);
  const draw = (ready: boolean, sub: Subscription | null, failed = false) =>
    act(() =>
      root.render(
        <SubscriptionCreationMotion
          selection={selection}
          visual={resolveSubscriptionCardVisual(DEFAULT_BRANDING, 0)}
          backendReady={ready}
          readySubscription={sub}
          failed={failed}
          planName="Demo"
          labels={{ creating: '', calibrating: '', waiting: '', ready: '', failed: '', failedHint: '' }}
          onSequenceComplete={complete}
        />,
      ),
    );
  try {
    draw(false, null);
    act(() => vi.advanceTimersByTime(900));
    draw(true, null);
    draw(true, row, true);
    expect(complete).not.toHaveBeenCalled();
    draw(true, row);
    for (let n = 0; n < 75; n++)
      act(() => {
        vi.advanceTimersByTime(20);
      });
    draw(true, row);
    expect(complete).toHaveBeenCalledExactlyOnceWith(row);
  } finally {
    act(() => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
it.each(['error', 'success'] as const)(
  'holds at the end until the server returns %s, then settles once',
  (status) => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.useFakeTimers({ now: 0 });
    vi.spyOn(performance, 'now').mockImplementation(() => Date.now());
    const node = document.createElement('div'),
      root = createRoot(node),
      success = vi.fn(),
      restore = vi.fn();
    const v = defaultStudio();
    v.remove = { ...defaultTrack(), effects: ['wind'], durationMs: 800 };
    const selected = motionSelection(v, { ...ctx, kind: 'remove' });
    const draw = (pending: boolean) =>
      act(() =>
        root.render(
          <SubscriptionDeletionMotion
            selection={selected}
            active
            visual={null}
            startedAtMs={0}
            serverStatus={pending ? 'pending' : status}
            serverSettledAtMs={pending ? null : 1700}
            reducedMotion={false}
            holdingLabel="wait"
            successLabel="complete"
            handoff={false}
            onSuccessExitComplete={success}
            onRestoreComplete={restore}
          >
            <div data-real="" />
          </SubscriptionDeletionMotion>,
        ),
      );
    try {
      draw(true);
      const original = node.querySelector('[data-real]');
      act(() => vi.advanceTimersByTime(1700));
      expect(node.textContent).toContain('wait');
      expect(success).not.toHaveBeenCalled();
      expect(restore).not.toHaveBeenCalled();
      draw(false);
      act(() => vi.advanceTimersByTime(600));
      draw(false);
      expect(node.querySelector('[data-real]')).toBe(original);
      expect(success).toHaveBeenCalledTimes(status === 'success' ? 1 : 0);
      expect(restore).toHaveBeenCalledTimes(status === 'error' ? 1 : 0);
    } finally {
      act(() => root.unmount());
      vi.restoreAllMocks();
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  },
);

it('preserves the operator accent including short and translucent colors', () => {
  expect(effectColor('theme', '#f06a')).toBe('#ff0066aa');
  expect(effectColor('theme', ' #7654cc99 ')).toBe('#7654cc99');
  expect(accentColor('theme', '#7654cc99')).toBe('#7654cc');
  expect(effectColor('#102030', '#abcdef')).toBe('#102030');
});
it('reacts to motion preference changes and removes its legacy WebKit listener', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const listeners = new Set<() => void>();
  const media = {
    matches: false,
    addListener: (cb: () => void) => listeners.add(cb),
    removeListener: (cb: () => void) => listeners.delete(cb),
  };
  vi.stubGlobal('matchMedia', () => media);
  const holder = document.createElement('div');
  const root = createRoot(holder);
  function Probe() {
    return <span>{String(useMotionPreference())}</span>;
  }
  try {
    act(() => root.render(<Probe />));
    expect(holder.textContent).toBe('false');
    act(() => {
      media.matches = true;
      listeners.forEach((f) => f());
    });
    expect(holder.textContent).toBe('true');
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
  expect(listeners.size).toBe(0);
});

it('keeps the hard split at 75% of a two-tone operator gradient', () => {
  const view = document.createElement('div');
  view.style.backgroundImage = 'linear-gradient(90deg, #ed174b 0%, #ed174b 75%, #334fff 75%, #334fff 100%)';
  const addColorStop = vi.fn();
  const noop = () => undefined;
  const canvas = {
    scale: noop,
    fillRect: noop,
    save: noop,
    restore: noop,
    beginPath: noop,
    rect: noop,
    clip: noop,
    translate: noop,
    createLinearGradient: () => ({ addColorStop }),
  };
  vi.spyOn(view, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 360, 190));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    canvas as unknown as CanvasRenderingContext2D,
  );
  try {
    expect(paintSurface(view, '#7654cc')).toBeTruthy();
    expect(addColorStop.mock.calls.map(([at]) => at)).toEqual([0, 0.75, 0.75, 1]);
  } finally {
    vi.restoreAllMocks();
  }
});
