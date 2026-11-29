/**
 * THE TWO PARTS OF A SUBSCRIPTION, as every traffic line reads them.
 *
 * A plan may have a second part with its own servers and its own traffic. The
 * panel sends `parts` — exactly two, the primary first — and nothing for an
 * ordinary subscription. `readSubscriptionParts` is the one reader: it decides
 * whether a screen draws two rows or the single line it always drew, and for
 * each row whether the part is capped, how full its bar is and what colour it
 * is. The rules are the owner's: 80% is the warning, 100% — or the panel's
 * `limited` — is «трафик закончился».
 *
 * Anything that is not two well-formed parts must read as NO parts: half a
 * pair of rows would be a statement about traffic nobody made.
 */
import { describe, expect, it } from 'vitest';

import { formatGigabytes, readSubscriptionParts } from '../../web/src/lib/subscription-parts';
import type { SubscriptionPart } from '../../web/src/types/api';

function part(key: SubscriptionPart['key'], fields: Partial<SubscriptionPart> = {}): SubscriptionPart {
  return {
    key,
    label: key === 'primary' ? 'Обычные' : '🛡 Обход',
    trafficLimit: null,
    trafficUsed: 0,
    limited: false,
    shownInApp: key === 'primary',
    ...fields,
  };
}

function read(first: unknown, second: unknown) {
  return readSubscriptionParts({ parts: [first, second] });
}

describe('which subscriptions have two rows', () => {
  it('one with two parts — the primary first, however they arrived', () => {
    const inOrder = read(part('primary'), part('secondary'));
    const reversed = read(part('secondary'), part('primary'));
    expect(inOrder?.map((p) => p.key)).toEqual(['primary', 'secondary']);
    expect(reversed?.map((p) => p.key)).toEqual(['primary', 'secondary']);
    expect(inOrder?.map((p) => p.label)).toEqual(['Обычные', '🛡 Обход']);
  });

  it.each([
    ['no field at all (an ordinary subscription, or an older panel)', {}],
    ['null', { parts: null }],
    ['an empty list', { parts: [] }],
    ['one part', { parts: [part('primary')] }],
    ['three parts', { parts: [part('primary'), part('secondary'), part('secondary')] }],
    ['the same key twice', { parts: [part('primary'), part('primary')] }],
    ['a key it does not know', { parts: [part('primary'), { ...part('secondary'), key: 'third' }] }],
    ['a limit that is not a number', { parts: [part('primary'), { ...part('secondary'), trafficLimit: '100' }] }],
    ['a limit that was never sent', { parts: [part('primary'), { key: 'secondary', label: 'x' }] }],
    ['an entry that is not an object', { parts: [part('primary'), 'secondary'] }],
    ['not a list', { parts: { primary: part('primary'), secondary: part('secondary') } }],
  ])('not %s', (_name, subscription) => {
    expect(readSubscriptionParts(subscription)).toBeNull();
  });

  it('not a missing subscription either', () => {
    expect(readSubscriptionParts(null)).toBeNull();
    expect(readSubscriptionParts(undefined)).toBeNull();
  });
});

describe('a capped part', () => {
  const capped = (used: number | null, fields: Partial<SubscriptionPart> = {}) =>
    read(part('primary'), part('secondary', { trafficLimit: 100, trafficUsed: used, ...fields }))?.[1];

  it('fills its bar with what is used, and stays calm under 80%', () => {
    expect(capped(12)).toMatchObject({ limit: 100, used: 12, progress: 0.12, tone: 'calm' });
    expect(capped(79.9)?.tone).toBe('calm');
  });

  it('turns to the warning from 80%', () => {
    expect(capped(80)).toMatchObject({ progress: 0.8, tone: 'warning' });
    expect(capped(99.9)?.tone).toBe('warning');
  });

  it('is spent at 100%, and never draws past the end of its bar', () => {
    expect(capped(100)).toMatchObject({ progress: 1, tone: 'spent' });
    expect(capped(140)).toMatchObject({ used: 140, progress: 1, tone: 'spent' });
  });

  it("is spent when the panel says so, whatever the arithmetic — and its bar is full", () => {
    expect(capped(40, { limited: true })).toMatchObject({ used: 40, progress: 1, tone: 'spent' });
    expect(capped(null, { limited: true })).toMatchObject({ used: null, progress: 1, tone: 'spent' });
  });

  it('with usage unknown has an empty bar and no claim about what is used', () => {
    expect(capped(null)).toMatchObject({ used: null, progress: 0, tone: 'calm' });
    // A negative or non-numeric figure is not usage.
    expect(capped(-3)?.used).toBeNull();
    expect(read(part('primary'), { ...part('secondary', { trafficLimit: 100 }), trafficUsed: '12' })?.[1].used).toBeNull();
  });
});

describe('a part with no cap', () => {
  it('has no bar to fill and is never in the warning colour, however much went through', () => {
    const [primary] = read(part('primary', { trafficLimit: null, trafficUsed: 35.2 }), part('secondary')) ?? [];
    expect(primary).toMatchObject({ limit: null, used: 35.2, progress: null, tone: 'calm' });
    expect(read(part('primary', { trafficUsed: 9000 }), part('secondary'))?.[0].tone).toBe('calm');
  });

  it('is what zero and below mean too, as on every other traffic line of the cabinet', () => {
    expect(read(part('primary', { trafficLimit: 0 }), part('secondary'))?.[0].limit).toBeNull();
    expect(read(part('primary', { trafficLimit: -1 }), part('secondary'))?.[0].limit).toBeNull();
  });

  it("still reads as spent if the panel says its servers are off", () => {
    expect(read(part('primary', { limited: true }), part('secondary'))?.[0]).toMatchObject({ tone: 'spent', progress: 1 });
  });
});

describe('the caption', () => {
  it("is the operator's, trimmed, and cut at 24 characters without splitting an emoji", () => {
    expect(read(part('primary', { label: '  Обычные  ' }), part('secondary'))?.[0].label).toBe('Обычные');
    const long = `${'я'.repeat(23)}🛡 и ещё`;
    expect(read(part('primary', { label: long }), part('secondary'))?.[0].label).toBe(`${'я'.repeat(23)}🛡`);
  });

  it('is empty when there is none, so the row can number the part itself', () => {
    expect(read(part('primary', { label: '   ' }), part('secondary'))?.[0].label).toBe('');
    expect(read({ ...part('primary'), label: 7 }, part('secondary'))?.[0].label).toBe('');
  });
});

describe('gigabytes as a customer reads them', () => {
  it('two decimals under ten, one from there on, in the language of the interface', () => {
    expect(formatGigabytes(35.24, 'ru-RU')).toBe('35,2');
    expect(formatGigabytes(35.24, 'en-US')).toBe('35.2');
    expect(formatGigabytes(0.044, 'ru-RU')).toBe('0,04');
    expect(formatGigabytes(100, 'ru-RU')).toBe('100');
    expect(formatGigabytes(1500.5, 'en-US')).toBe('1500.5');
    expect(formatGigabytes(0, 'ru-RU')).toBe('0');
  });
});
