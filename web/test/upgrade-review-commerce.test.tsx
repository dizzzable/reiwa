// @vitest-environment jsdom

/**
 * What the plan-change review now says, and one thing it now does.
 *
 * The review is the last screen before money moves, and it was missing most of
 * what the other two flows put there:
 *
 *   - a PROMO FIELD and a discount row (B1). A code works on a plan change
 *     exactly as it does on a purchase — the panel prices UPGRADE through the
 *     same discount path — but there was no field, and `basePrice` /
 *     `discountPercent`, which the BFF has always sent, were never read;
 *   - POINTS (B7). The panel credits them for any paid payment; the review said
 *     nothing, so a buyer could not see what the purchase earns;
 *   - the effective monthly rate (A1), which the tariff card and the purchase
 *     step already print;
 *   - the two facts about the new plan the quote cannot carry: how its traffic
 *     is counted (B9) and what its second part holds (C2);
 *   - the PARTNER BALANCE (C1), which the panel accepts for an UPGRADE and which
 *     the cabinet offered on the purchase and renewal reviews only.
 *
 * A panel that sends none of the new fields must still produce exactly the review
 * it produced before — that is the last test in this file.
 */

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Plan, SubscriptionQuote } from '../src/types/api';

const priceDisplay = vi.hoisted(() => ({ emr: false, showPeriodTotal: true }));
const quoteData = vi.hoisted(() => ({ current: {} as SubscriptionQuote }));
const catalogData = vi.hoisted(() => ({ current: [] as Plan[] }));
const partnerData = vi.hoisted(() => ({
  current: null as null | {
    isActive: boolean;
    balancePaymentEnabled: boolean;
    balanceCurrency: string | null;
    balance: number;
  },
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      opts ? `${key}:${JSON.stringify(opts)}` : key,
    i18n: { language: 'ru' },
  }),
}));

vi.mock('react-router', () => ({
  useNavigate: () => () => undefined,
}));

vi.mock('sonner', () => ({
  toast: { success: () => undefined, error: () => undefined },
}));

/** Answers each query by its key — the review asks four different ones. */
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: async () => undefined, resetQueries: async () => undefined }),
  useQuery: ({ queryKey }: { queryKey: readonly unknown[] }) => {
    const [name] = queryKey;
    if (name === 'upgrade-quote') return { data: quoteData.current, isLoading: false, error: null };
    if (name === 'plans') return { data: catalogData.current, isLoading: false };
    if (name === 'partner') return { data: partnerData.current };
    if (name === 'payment-methods') return { data: { methods: [] } };
    return { data: undefined };
  },
  useMutation: () => ({ mutate: () => undefined, isPending: false, isSuccess: false }),
}));

const store = vi.hoisted(() => ({
  current: {
    selectedSubscriptionId: 'sub-1',
    selectedPlan: { id: 'plan-pro', name: 'Pro', durations: [{ id: 'd365', days: 365 }] },
    selectedDurationDays: 365,
    selectedGateway: { id: 'YOOKASSA', label: 'ЮKassa', currency: 'USD' },
    selectedSavedPaymentMethodId: null as string | null,
    setStep: () => undefined,
    reset: () => undefined,
  },
}));

vi.mock('@/stores/upgrade.store', () => ({ useUpgradeStore: () => store.current }));

vi.mock('@/lib/api-client', () => ({
  activatePromocode: async () => ({ step: 'ACTIVATED' }),
  createUpgradeCheckout: async () => ({ paymentId: 'pay-1' }),
  getAllSubscriptions: async () => ({ subscriptions: [] }),
  getPartnerInfo: async () => partnerData.current,
  getPaymentMethods: async () => ({ methods: [] }),
  getPlatformPolicy: async () => ({ accessMode: 'PUBLIC' }),
  getPlans: async () => catalogData.current,
  getQuote: async () => quoteData.current,
  getUpgradeOptions: async () => ({ plans: [], warnings: [] }),
  payWithPartnerBalance: async () => ({ paymentId: 'pay-balance' }),
}));

vi.mock('@/lib/branding-provider', async () => {
  const { DEFAULT_BRANDING } = await import('@/types/branding');
  return {
    useBranding: () => ({
      branding: DEFAULT_BRANDING,
      defaultCurrency: 'USD',
      customIcons: [],
      priceDisplay: { ...priceDisplay },
    }),
  };
});

vi.mock('@/lib/operator-time-zone', () => ({ useOperatorTimeZone: () => 'UTC' }));
vi.mock('@/lib/partner-balance-hold', () => ({
  standingBalanceHold: () => null,
  balanceHoldRefusalMessage: () => null,
}));
vi.mock('@/lib/session-check', () => ({ readSessionCheckRefusal: () => null }));

vi.mock('@/features/purchase/components/gateway-picker', () => ({
  GatewayPicker: () => null,
  AutopayConsentNotice: () => null,
}));
vi.mock('@/features/purchase/components/promo-input', () => ({
  PromoInput: () => <div data-testid="promo-input" />,
}));
vi.mock('@/features/partner/partner-balance-hold-notice', () => ({
  PartnerBalanceHoldNotice: () => null,
}));
vi.mock('@/components/ui/tip-card', () => ({
  TipCard: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('@/components/ui/stadium-button', () => ({
  // Strips the component's own props so the shallow stand-in does not warn
  // about `fullWidth` / `glow` / `loading` reaching a DOM element.
  StadiumButton: ({
    children,
    fullWidth: _fullWidth,
    glow: _glow,
    loading: _loading,
    icon: _icon,
    variant: _variant,
    size: _size,
    ...props
  }: React.ComponentProps<'button'> & {
    fullWidth?: boolean;
    glow?: boolean;
    loading?: boolean;
    icon?: React.ReactNode;
    variant?: string;
    size?: string;
  }) => <button {...props}>{children}</button>,
}));

import { UpgradeReview } from '../src/features/upgrade/upgrade-page';

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function render(): void {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root?.render(<UpgradeReview refused={false} />);
  });
}

const text = (): string => container?.textContent ?? '';

const QUOTE: SubscriptionQuote = {
  planId: 'plan-pro',
  planName: 'Pro',
  durationDays: 365,
  currency: 'USD',
  basePrice: 120,
  discountPercent: 20,
  finalPrice: 96,
  gatewayType: 'YOOKASSA',
};

const CATALOG_PLAN: Plan = {
  id: 'plan-pro',
  name: 'Pro',
  description: null,
  tag: null,
  type: 'BOTH',
  availability: 'AVAILABLE',
  trafficLimit: 500,
  deviceLimit: 3,
  trafficLimitStrategy: 'MONTH',
  secondPart: {
    trafficLimit: 200,
    primaryLabel: 'Обычные',
    serverLabel: 'Обход',
    shownInApp: 'primary',
  },
  orderIndex: 0,
  durations: [{ id: 'd365', days: 365, prices: [{ currency: 'USD', price: '96.00' }], cashbackPoints: 96 }],
};

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  priceDisplay.emr = false;
  priceDisplay.showPeriodTotal = true;
  quoteData.current = QUOTE;
  catalogData.current = [CATALOG_PLAN];
  partnerData.current = null;
});

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  vi.unstubAllGlobals();
});

describe('UpgradeReview commerce', () => {
  it('offers the promo field and shows the discount it priced with', () => {
    render();

    expect(container?.querySelector('[data-testid="promo-input"]')).not.toBeNull();
    expect(text()).toContain('upgrade.discount');
    expect(text()).toContain('−20%');
    // The price before the discount stays visible, struck through: a percentage
    // on its own does not say what the change costs.
    expect(text()).toContain('upgrade.basePrice');
    expect(text()).toContain('120.00');
  });

  it('says nothing about a discount when the panel applied none', () => {
    quoteData.current = { ...QUOTE, discountPercent: 0, basePrice: 96 };
    render();

    expect(text()).not.toContain('upgrade.discount');
    expect(text()).not.toContain('upgrade.basePrice');
  });

  it('prints the points this change earns', () => {
    render();

    expect(text()).toContain('upgrade.cashback');
    expect(text()).toContain('purchase.duration.cashback');
    expect(text()).toContain('96');
  });

  it('prints the monthly rate with EMR on, and the period total beside it', () => {
    priceDisplay.emr = true;
    render();

    // 96 for a year is 8 a month.
    expect(text()).toContain('8.00');
    expect(text()).toContain('plans.perMonth');
    expect(text()).toContain('96.00');
  });

  it('prints the sum billed when EMR is off', () => {
    render();

    expect(text()).toContain('96.00');
    expect(text()).not.toContain('plans.perMonth');
  });

  it('says how the new plan counts its traffic, and what its second part holds', () => {
    render();

    expect(text()).toContain('purchase.quote.trafficReset');
    expect(text()).toContain('plans.trafficStrategy.month');
    expect(text()).toContain('purchase.quote.secondPart');
    expect(text()).toContain('plans.secondPartTraffic');
    expect(text()).toContain('Обход');
  });

  it('offers the partner balance when the panel would accept it', () => {
    partnerData.current = {
      isActive: true,
      balancePaymentEnabled: true,
      balanceCurrency: 'USD',
      // 40.00, well above the 96.00? No — 40 is below. The balance is 200.00.
      balance: 20000,
    };
    render();

    expect(text()).toContain('upgrade.payWithBalance');
    expect(text()).toContain('200.00');
  });

  it('offers nothing from a balance that cannot cover the change', () => {
    partnerData.current = {
      isActive: true,
      balancePaymentEnabled: true,
      balanceCurrency: 'USD',
      balance: 500,
    };
    render();

    expect(text()).not.toContain('upgrade.payWithBalance');
  });

  it('is exactly the old review when the panel sends none of the new fields', () => {
    // A panel older than every field this release added. Nothing may appear that
    // the cabinet cannot back with an answer: no points, no strategy, no second
    // part, no discount row, no balance.
    quoteData.current = { ...QUOTE, basePrice: 96, discountPercent: 0 };
    catalogData.current = [];
    render();

    expect(text()).not.toContain('upgrade.cashback');
    expect(text()).not.toContain('purchase.quote.trafficReset');
    expect(text()).not.toContain('purchase.quote.secondPart');
    expect(text()).not.toContain('upgrade.discount');
    expect(text()).not.toContain('upgrade.payWithBalance');
    expect(text()).toContain('upgrade.total');
    expect(text()).toContain('96.00');
  });
});
