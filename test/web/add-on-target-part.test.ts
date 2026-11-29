import { describe, expect, it } from 'vitest';

import {
  decideTargetPart,
  entitlementPartLabel,
  isTargetPartSettled,
  readPartLabel,
  targetPartsOf,
  targetPartToSend,
} from '../../web/src/features/addons/target-part.js';

/**
 * Which part of a subscription of two parts an add-on is for — the decision
 * the add-ons page renders, tested where it is made.
 *
 * Three outcomes and no fourth: two parts → the customer chooses and nothing
 * is sent until they have; one → it is sent without asking; none → nothing is
 * shown or sent, which is every subscription that is not of two parts.
 */

const traffic = (targetParts?: unknown) => ({ type: 'EXTRA_TRAFFIC', targetParts: targetParts as never });
const reset = (targetParts?: unknown) => ({ type: 'RESET_TRAFFIC', targetParts: targetParts as never });
const devices = (targetParts?: unknown) => ({ type: 'EXTRA_DEVICES', targetParts: targetParts as never });

describe('targetPartsOf', () => {
  it('reads the panel’s list, in the panel’s order', () => {
    expect(targetPartsOf(traffic(['secondary']))).toEqual(['secondary']);
    expect(targetPartsOf(reset(['secondary', 'primary']))).toEqual(['secondary', 'primary']);
    expect(targetPartsOf(traffic(['primary', 'secondary']))).toEqual(['primary', 'secondary']);
  });

  it('is empty for a subscription of one part and for an older panel', () => {
    expect(targetPartsOf({ type: 'EXTRA_TRAFFIC' })).toEqual([]);
    expect(targetPartsOf(traffic(null))).toEqual([]);
    expect(targetPartsOf(reset([]))).toEqual([]);
  });

  it('never asks about a part for devices, which both parts share', () => {
    expect(targetPartsOf(devices(['primary', 'secondary']))).toEqual([]);
    expect(decideTargetPart(devices(['secondary']), 'secondary')).toEqual({ kind: 'none' });
  });

  it('keeps only the two names, each once', () => {
    expect(targetPartsOf(traffic(['secondary', 'tertiary', 'secondary', 2, null]))).toEqual(['secondary']);
    expect(targetPartsOf(traffic('secondary'))).toEqual([]);
    expect(targetPartsOf(traffic({ 0: 'primary' }))).toEqual([]);
  });
});

describe('decideTargetPart', () => {
  it('none: nothing shown, nothing sent — whatever was chosen for another add-on', () => {
    const decision = decideTargetPart(traffic(), 'secondary');

    expect(decision).toEqual({ kind: 'none' });
    expect(isTargetPartSettled(decision)).toBe(true);
    expect(targetPartToSend(decision)).toBeUndefined();
  });

  it('one: sent without asking, and a stale choice of the other part does not override it', () => {
    for (const chosen of [null, undefined, 'primary', 'secondary'] as const) {
      const decision = decideTargetPart(traffic(['secondary']), chosen);

      expect(decision).toEqual({ kind: 'implicit', part: 'secondary' });
      expect(isTargetPartSettled(decision)).toBe(true);
      expect(targetPartToSend(decision)).toBe('secondary');
    }
  });

  it('two: nothing is chosen for the customer, and nothing is sent until they choose', () => {
    const decision = decideTargetPart(traffic(['primary', 'secondary']), null);

    expect(decision).toEqual({ kind: 'choice', parts: ['primary', 'secondary'], chosen: null });
    expect(isTargetPartSettled(decision)).toBe(false);
    expect(targetPartToSend(decision)).toBeUndefined();
  });

  it.each(['primary', 'secondary'] as const)('two: the chosen part is the one sent — %s', (chosen) => {
    const decision = decideTargetPart(reset(['secondary', 'primary']), chosen);

    expect(decision).toEqual({ kind: 'choice', parts: ['secondary', 'primary'], chosen });
    expect(isTargetPartSettled(decision)).toBe(true);
    expect(targetPartToSend(decision)).toBe(chosen);
  });

  it('two: a choice that is not a part counts as not made', () => {
    const decision = decideTargetPart(traffic(['primary', 'secondary']), 'both' as never);

    expect(decision).toMatchObject({ kind: 'choice', chosen: null });
    expect(isTargetPartSettled(decision)).toBe(false);
  });
});

describe('readPartLabel', () => {
  const OFFER = { primary: { label: 'Обычные', finite: false }, secondary: { label: ' 🛡 Обход ', finite: true } };
  const SUBSCRIPTION = [
    { key: 'primary', label: 'Обычные', trafficLimit: null },
    { key: 'secondary', label: 'Обход', trafficLimit: 50 },
  ];

  it('reads the operator’s name from the offer and from a subscription’s parts', () => {
    expect(readPartLabel(OFFER, 'primary')).toBe('Обычные');
    expect(readPartLabel(OFFER, 'secondary')).toBe('🛡 Обход');
    expect(readPartLabel(SUBSCRIPTION, 'primary')).toBe('Обычные');
    expect(readPartLabel(SUBSCRIPTION, 'secondary')).toBe('Обход');
  });

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['a string', 'Обход'],
    ['an offer without the part', { primary: { label: 'Обычные' } }],
    ['a blank name', { secondary: { label: '   ' } }],
    ['a name that is not a string', { secondary: { label: 50 } }],
    ['a list without the part', [{ key: 'primary', label: 'Обычные' }]],
    ['a list of something else', ['secondary', null, 3]],
  ])('has no name to give for %s', (_name, parts) => {
    expect(readPartLabel(parts, 'secondary')).toBeNull();
  });
});

describe('entitlementPartLabel', () => {
  const SUBSCRIPTIONS = [
    { id: 'sub-one' },
    {
      id: 'sub-two',
      parts: [
        { key: 'primary', label: 'Обычные' },
        { key: 'secondary', label: 'Обход' },
      ],
    },
  ];
  const bought = (overrides: Record<string, unknown> = {}) => ({
    type: 'EXTRA_TRAFFIC',
    subscriptionId: 'sub-two',
    targetPart: 'secondary' as unknown,
    ...overrides,
  });

  it('names the part a bought add-on went to, from its own subscription', () => {
    expect(entitlementPartLabel(bought(), SUBSCRIPTIONS)).toBe('Обход');
    expect(entitlementPartLabel(bought({ targetPart: 'primary' }), SUBSCRIPTIONS)).toBe('Обычные');
    // A type this build has no name for still went to a part.
    expect(entitlementPartLabel(bought({ type: 'RESET_TRAFFIC' }), SUBSCRIPTIONS)).toBe('Обход');
  });

  it.each([
    ['no part on the row', bought({ targetPart: undefined }), SUBSCRIPTIONS],
    ['a part that is neither name', bought({ targetPart: 'both' }), SUBSCRIPTIONS],
    ['devices, shared by both parts', bought({ type: 'EXTRA_DEVICES' }), SUBSCRIPTIONS],
    ['a subscription without parts', bought({ subscriptionId: 'sub-one' }), SUBSCRIPTIONS],
    ['a subscription that is not in the list', bought({ subscriptionId: 'sub-gone' }), SUBSCRIPTIONS],
    ['a list that has not loaded', bought(), undefined],
    ['an empty list', bought(), []],
  ])('names nothing for %s', (_name, entitlement, subscriptions) => {
    expect(entitlementPartLabel(entitlement, subscriptions)).toBeNull();
  });
});
