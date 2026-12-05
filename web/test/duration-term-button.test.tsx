// @vitest-environment jsdom

/**
 * A renewal term button that says what the term costs.
 *
 * The renewal list carries only `{ id, days }` per term, so both term pickers on
 * that page printed the day count and nothing else — while the purchase step has
 * always priced its terms. This is where a subscriber chooses between a month and
 * a year, which is the one decision a price per term exists to inform.
 *
 * Three things are pinned: the price and the points are shown, the rate follows
 * the «Цены в кабинете» switch, and a term the catalogue cannot price is EXACTLY
 * the old button (a day count, no invented price).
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

import { DurationTermButton } from '../src/features/renewal/duration-term-button';

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const HINT: DurationPriceHint = {
  currency: 'USD',
  amount: 96,
  originalAmount: 120,
  discountPercent: 20,
  discountSource: 'PURCHASE',
  cashbackPoints: 96,
};

function render(props: Partial<React.ComponentProps<typeof DurationTermButton>> = {}): void {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <DurationTermButton
        days={365}
        active={false}
        hint={HINT}
        priceDisplay={{ emr: false, showPeriodTotal: true }}
        onSelect={() => undefined}
        {...props}
      />,
    );
  });
}

const text = (): string => container?.textContent ?? '';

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

describe('DurationTermButton', () => {
  it('prints what the term costs and what it earns', () => {
    render();

    expect(text()).toContain('purchase.duration.days');
    expect(text()).toContain('96.00');
    expect(text()).toContain('purchase.duration.cashback');
  });

  it('prints the monthly rate when «Цены в кабинете» asks for it', () => {
    render({ priceDisplay: { emr: true, showPeriodTotal: true } });

    // 96 a year is 8 a month, and the total stays beside it.
    expect(text()).toContain('8.00');
    expect(text()).toContain('plans.perMonth');
    expect(text()).toContain('96.00');
  });

  it('is exactly the old button for a term the catalogue cannot price', () => {
    render({ hint: null });

    expect(text()).toContain('purchase.duration.days');
    expect(text()).not.toContain('96.00');
    expect(text()).not.toContain('purchase.duration.cashback');
    expect(text()).not.toContain('price-rate');
  });

  it('prints no pill when the panel says nothing about points', () => {
    render({ hint: { ...HINT, cashbackPoints: 0 } });

    expect(text()).toContain('96.00');
    expect(text()).not.toContain('purchase.duration.cashback');
  });

  it('reports the press, and which term is the chosen one', () => {
    const pressed: string[] = [];
    render({ active: true, onSelect: () => pressed.push('selected') });

    const button = container?.querySelector('button');
    expect(button?.getAttribute('aria-pressed')).toBe('true');
    act(() => {
      button?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(pressed).toEqual(['selected']);
  });
});
