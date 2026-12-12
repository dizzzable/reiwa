// @vitest-environment jsdom

/**
 * The renewal's term picker: terms in one bar, the chosen term's price printed
 * once beneath it.
 *
 * What is pinned, and why each one matters:
 *  1. Every term is offered and repor/ts its press — the choice still works.
 *  2. The price is printed ONCE. The old pills printed it twice («₽199.00 в
 *     месяц ₽199.00 за 1 месяц»); that duplication is the defect this component
 *     was rewritten for, so a regression to it must fail here.
 *  3. The monthly rate follows «Цены в кабинете», and the period total stays
 *     beside it unless the operator removed it.
 *  4. A term the catalogue cannot price says only its day count — no invented
 *     price.
 *  5. A single term draws NO bar: one segment is a choice that is not a choice.
 *  6. The discount badge is the PANEL's number, never a recomputation.
 *  7. The bar and the price sit on operator tokens, not on `rounded-full` — the
 *     bug the owner asked about on 12.12.2026.
 */

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DurationPriceHint } from '../src/features/plans/duration-price-hint';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      opts ? `${key}:${JSON.stringify(opts)}` : key,
  }),
}));

vi.mock('motion/react', () => ({
  // The spring is not what these tests are about; render plain elements so the
  // tree can be inspected without a layout engine.
  motion: {
    span: ({ children }: { children?: unknown }) => (
      <span data-motion="thumb">{children as never}</span>
    ),
  },
  useReducedMotion: () => true,
}));

import { DurationTermPicker, type DurationTerm } from '../src/features/renewal/duration-term-button';

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const TERMS: DurationTerm[] = [
  { id: 'd30', days: 30 },
  { id: 'd90', days: 90 },
  { id: 'd365', days: 365 },
];

/** 96 a year, and 8 a month when the rate is asked for. */
const HINT: DurationPriceHint = {
  currency: 'USD',
  amount: 96,
  originalAmount: 120,
  discountPercent: 20,
  discountSource: 'PURCHASE',
  cashbackPoints: 96,
};

function render(
  props: Partial<React.ComponentProps<typeof DurationTermPicker>> = {},
): void {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <DurationTermPicker
        terms={TERMS}
        selectedDays={365}
        hintFor={() => HINT}
        priceDisplay={{ emr: false, showPeriodTotal: true }}
        onSelect={() => undefined}
        {...props}
      />,
    );
  });
}

const text = (): string => container?.textContent ?? '';
const buttons = (): HTMLButtonElement[] => [
  ...(container?.querySelectorAll('button') ?? []),
];

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
});

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  vi.unstubAllGlobals();
});

describe('DurationTermPicker', () => {
  it('offers every term and reports which one is chosen', () => {
    render();

    const all = buttons();
    expect(all).toHaveLength(3);
    expect(all.map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true']);
  });

  it('prints the chosen term price exactly once', () => {
    render({ priceDisplay: { emr: true, showPeriodTotal: true } });

    // 96 a year is 8 a month; the total is beside it, and neither is repeated.
    expect(text()).toContain('8.00');
    const eights = text().match(/8\.00/g) ?? [];
    expect(eights, 'the headline figure is printed more than once').toHaveLength(1);
    expect(text()).toContain('plans.perMonth');
  });

  it('keeps the period total beside the rate, and drops it when the operator says so', () => {
    render({ priceDisplay: { emr: true, showPeriodTotal: true } });
    expect(text()).toContain('96.00');

    render({ priceDisplay: { emr: true, showPeriodTotal: false } });
    expect(text()).not.toContain('96.00');
  });

  it('prints the period price, not a rate, when EMR is off', () => {
    render({ priceDisplay: { emr: false, showPeriodTotal: true } });

    expect(text()).toContain('96.00');
    expect(text()).not.toContain('plans.perMonth');
  });

  it('says only the day count for a term the catalogue cannot price', () => {
    render({ hintFor: () => null });

    // The mock renders `key:{"count":N}`, so the fallback is the day count alone.
    expect(text()).toContain('purchase.duration.days:{"count":365}');
    expect(text()).not.toContain('96.00');
    expect(text()).not.toContain('purchase.duration.cashback');
  });

  it('draws no bar when the plan offers a single term', () => {
    render({ terms: [TERMS[0]!], selectedDays: 30 });

    expect(buttons()).toHaveLength(0);
    expect(container?.querySelector('[role="group"]')).toBeNull();
    // The price is still there — the block is not empty, it just has no choice.
    expect(text()).toContain('96.00');
  });

  it('prints the panel discount, and nothing when the panel says there is none', () => {
    render();
    expect(text()).toContain('−20%');

    render({ hintFor: () => ({ ...HINT, discountPercent: 0, discountSource: 'NONE' }) });
    expect(text()).not.toContain('−20%');
  });

  it('shows the points the panel sent', () => {
    render();
    expect(text()).toContain('purchase.duration.cashback');

    render({ hintFor: () => ({ ...HINT, cashbackPoints: 0 }) });
    expect(text()).not.toContain('purchase.duration.cashback');
  });

  it('takes its corners from the operator pill token, not from rounded-full', () => {
    render();

    const bar = container?.querySelector('[role="group"]');
    expect(bar?.className).toContain('rounded-[var(--radius-pill)]');
    const markup = container?.innerHTML ?? '';
    expect(markup, 'a hard-coded pill radius would ignore the operator theme').not.toContain(
      'rounded-full',
    );
  });

  it('reports the press so the parent can store the term', () => {
    const pressed: number[] = [];
    render({ onSelect: (days) => pressed.push(days) });

    act(() => {
      buttons()[1]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(pressed).toEqual([90]);
  });

  it('falls back to the first term when nothing was chosen yet', () => {
    render({ selectedDays: null });

    expect(buttons()[0]?.getAttribute('aria-pressed')).toBe('true');
    // 30 days at 96 is 96 for the period.
    expect(text()).toContain('96.00');
  });
});
