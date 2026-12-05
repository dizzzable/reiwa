// @vitest-environment jsdom

/**
 * The promo field on the payment screen drives the panel's own steps.
 *
 * Activation is not one answer. A code that grants a plan or extra days has to
 * know WHICH subscription it lands on, and a buyer who holds none has to agree to
 * a new one being created — the panel answers `SELECT_SUBSCRIPTION` or
 * `CREATE_NEW` and waits. The field used to treat either as a plain error, so a
 * code the dedicated /promo screen activates in two taps did not work on the one
 * screen where the buyer was already paying. It was also the last place that
 * counted anything but ACTIVATED as "applied" only by throwing.
 *
 * What is pinned here: the two steps exist, the chosen subscription rides back
 * into the activation, the green check appears ONLY on ACTIVATED, and a step
 * that the panel adds later does not pass for a discount.
 */

import { act, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PromoActivationResult } from '../src/lib/api-client/promocodes';

const subscriptions = vi.hoisted(() => ({
  data: {
    subscriptions: [
      { id: 'sub-1', status: 'ACTIVE', isTrial: false, plan: { name: 'Basic' } },
      { id: 'sub-2', status: 'ACTIVE', isTrial: false, plan: { name: 'Pro' } },
    ],
  },
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      opts ? `${key}:${JSON.stringify(opts)}` : key,
  }),
}));

vi.mock('motion/react', () => ({
  motion: {
    div: ({ children, ...props }: ComponentProps<"div">) => <div {...props}>{children}</div>,
    p: ({ children, ...props }: ComponentProps<"p">) => <p {...props}>{children}</p>,
  },
  AnimatePresence: ({ children }: { children: unknown }) => children,
}));

vi.mock('@tanstack/react-query', () => ({
  useQuery: () => ({ data: subscriptions.data }),
  useMutation: (options: {
    mutationFn: (opts: { subscriptionId?: string; confirmCreateNew?: boolean }) => Promise<unknown>;
    onSuccess: (result: unknown) => void;
    onError: () => void;
  }) => ({
    isPending: false,
    mutate: (opts: { subscriptionId?: string; confirmCreateNew?: boolean }) => {
      void options.mutationFn(opts).then(options.onSuccess, options.onError);
    },
  }),
}));

vi.mock('@/lib/api-client', () => ({
  getAllSubscriptions: async () => subscriptions.data,
}));

vi.mock('@/lib/subscription-query-keys', () => ({
  subscriptionQueryKeys: { all: ['subscriptions'] },
}));

vi.mock('@/components/ui/button', () => ({
  Button: ({ children, ...props }: ComponentProps<'button'>) => <button {...props}>{children}</button>,
}));

import { PromoInput } from '../src/features/purchase/components/promo-input';

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function render(node: React.ReactNode): void {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root?.render(node);
  });
}

const text = (): string => container?.textContent ?? '';

function findByText(needle: string): HTMLButtonElement | undefined {
  return [...(container?.querySelectorAll('button') ?? [])].find((button) =>
    (button.textContent ?? '').includes(needle),
  );
}

function typeCode(value: string): void {
  const input = container?.querySelector('input');
  if (!input) throw new Error('no promo input rendered');
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function press(button: HTMLButtonElement | undefined): Promise<void> {
  if (!button) throw new Error('no button');
  await act(async () => {
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
}

const activated: PromoActivationResult = {
  step: 'ACTIVATED',
  messageKey: 'ntf-promocode-activated',
  errorCode: null,
  availableSubscriptionIds: [],
  reward: null,
};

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

describe('PromoInput steps', () => {
  it('asks which subscription the reward lands on, then activates it', async () => {
    const calls: Array<{ subscriptionId?: string; confirmCreateNew?: boolean }> = [];
    const activate = vi.fn(async (_code: string, opts?: { subscriptionId?: string }) => {
      calls.push({ ...opts });
      if (calls.length === 1) {
        return { ...activated, step: 'SELECT_SUBSCRIPTION' as const, availableSubscriptionIds: ['sub-1', 'sub-2'] };
      }
      return activated;
    });
    const applied: (string | null)[] = [];
    render(<PromoInput activate={activate} onPromoApplied={(code) => applied.push(code)} />);

    typeCode('gift2026');
    await press(findByText('promo.activate'));

    // Step one: the panel's own list, named by the subscription's plan.
    expect(text()).toContain('promo.selectSubscription.title');
    expect(text()).toContain('Basic');
    expect(text()).toContain('Pro');
    expect(applied).toEqual([]);

    await press(findByText('Pro'));

    expect(activate).toHaveBeenLastCalledWith('GIFT2026', { subscriptionId: 'sub-2' });
    expect(applied).toEqual(['GIFT2026']);
    expect(text()).toContain('GIFT2026');
  });

  it('asks before the code creates a brand-new subscription', async () => {
    const activate = vi.fn(async (_code: string, _opts?: { confirmCreateNew?: boolean }) => activated);
    const applied: (string | null)[] = [];
    const caller = vi.fn(async (code: string, opts?: { confirmCreateNew?: boolean }) => {
      if (opts?.confirmCreateNew === true) return activated;
      return { ...activated, step: 'CREATE_NEW' as const };
    });
    render(<PromoInput activate={caller} onPromoApplied={(code) => applied.push(code)} />);

    typeCode('newplan');
    await press(findByText('promo.activate'));

    // Nothing is granted yet: creating a subscription is the buyer's decision.
    expect(text()).toContain('promo.createNew.title');
    expect(applied).toEqual([]);

    await press(findByText('promo.createNew.confirm'));

    expect(caller).toHaveBeenLastCalledWith('NEWPLAN', { confirmCreateNew: true });
    expect(applied).toEqual(['NEWPLAN']);
    expect(activate).not.toHaveBeenCalled();
    expect(text()).toContain('NEWPLAN');
  });

  it('reports a rejected code instead of a green check', async () => {
    const applied: (string | null)[] = [];
    render(
      <PromoInput
        activate={async () => ({ ...activated, step: 'REJECTED' as const, errorCode: 'PROMO_EXPIRED' })}
        onPromoApplied={(code) => applied.push(code)}
      />,
    );

    typeCode('EXPIRED1');
    await press(findByText('promo.activate'));

    expect(applied).toEqual([null]);
    expect(text()).toContain('promo.error');
    expect(text()).not.toContain('EXPIRED1');
  });

  it('does not pass a step it does not know for a discount', async () => {
    // A cabinet older than the panel: an unknown step must read as "not
    // applied", never as a silent success with no discount behind it.
    const applied: (string | null)[] = [];
    render(
      <PromoInput
        activate={async () => ({ ...activated, step: 'SOMETHING_NEW' as never })}
        onPromoApplied={(code) => applied.push(code)}
      />,
    );

    typeCode('future99');
    await press(findByText('promo.activate'));

    expect(applied).toEqual([null]);
    expect(text()).toContain('promo.error');
  });
});
