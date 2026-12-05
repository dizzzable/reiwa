// @vitest-environment jsdom

/**
 * Two facts about a plan's traffic the card never said.
 *
 * The panel publishes `trafficLimitStrategy` on the public catalog and the
 * cabinet declared it and never drew it: «500 ГБ» is both «every month» and «for
 * the whole term», and the buyer had to guess which. And a plan of two parts
 * carries TWO allowances on two sets of servers; printing only the first told
 * the buyer half of what they get.
 *
 * The negative cases are half of this file: a strategy this build does not know
 * must print nothing rather than a sentence that is not true of the plan, and a
 * plan of one part must grow no second line at all.
 */

import { act, type ComponentProps, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Plan, PlanDuration, PlanSecondPart } from '../src/types/api';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      opts ? `${key}:${JSON.stringify(opts)}` : key,
  }),
}));

vi.mock("motion/react", () => ({
  motion: {
    button: ({
      children,
      initial: _initial,
      animate: _animate,
      transition: _transition,
      ...props
    }: ComponentProps<"button"> & {
      initial?: unknown;
      animate?: unknown;
      transition?: unknown;
    }) => <button {...props}>{children}</button>,
    div: ({ children, ...props }: ComponentProps<"div">) => <div {...props}>{children}</div>,
  },
}));

vi.mock("@/lib/branding-provider", async () => {
  const { DEFAULT_BRANDING } = await import("@/types/branding");
  return {
    useBranding: () => ({
      branding: DEFAULT_BRANDING,
      defaultCurrency: "USD",
      customIcons: [],
      priceDisplay: { emr: false, showPeriodTotal: true },
    }),
  };
});

vi.mock("@/lib/card-effect-budget", () => ({
  useCardEffectSlot: () => ({ ref: () => undefined, active: false }),
}));
vi.mock("@/components/reactbits/card-effect-layer", () => ({ CardEffectLayer: () => null }));
vi.mock("@/components/ui/card-watermark", () => ({ CardWatermark: () => null }));

import { TariffCard } from "../src/features/plans/tariff-card";

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function duration(id: string, days: number, price: string): PlanDuration {
  return { id, days, prices: [{ currency: 'USD', price }] };
}

const SECOND_PART: PlanSecondPart = {
  trafficLimit: 200,
  primaryLabel: 'Обычные',
  serverLabel: 'Обход',
  shownInApp: 'primary',
};

function plan(overrides: Partial<Plan> = {}): Plan {
  return {
    id: 'plan-facts',
    name: 'Basic',
    description: null,
    tag: null,
    type: 'BOTH',
    availability: 'AVAILABLE',
    trafficLimit: 500,
    deviceLimit: 3,
    trafficLimitStrategy: 'NO_RESET',
    orderIndex: 0,
    durations: [duration('d30', 30, '10.00')],
    ...overrides,
  };
}

function render(node: ReactNode): void {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root?.render(node);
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

describe('TariffCard traffic facts', () => {
  it('says how the traffic is counted', () => {
    render(<TariffCard plan={plan({ trafficLimitStrategy: 'MONTH' })} onClick={() => undefined} />);

    expect(text()).toContain('plans.trafficStrategy.month');
  });

  it('names the purchase-date variant separately', () => {
    render(<TariffCard plan={plan({ trafficLimitStrategy: 'MONTH_ROLLING' })} onClick={() => undefined} />);

    expect(text()).toContain('plans.trafficStrategy.monthRolling');
  });

  it('says nothing for a strategy this build does not know', () => {
    // A panel newer than the cabinet: an unknown value is not a licence to
    // print the wrong sentence about how this plan's traffic works.
    render(<TariffCard plan={plan({ trafficLimitStrategy: 'FORTNIGHT' })} onClick={() => undefined} />);

    expect(text()).not.toContain('plans.trafficStrategy');
  });

  it('prints the second part' + "'s own allowance with the operator's caption for its servers", () => {
    render(<TariffCard plan={plan({ secondPart: SECOND_PART })} onClick={() => undefined} />);

    expect(text()).toContain('plans.secondPartTraffic');
    expect(text()).toContain('200');
    expect(text()).toContain('Обход');
  });

  it('says «unlimited» for a second part with no limit', () => {
    render(
      <TariffCard
        plan={plan({ secondPart: { ...SECOND_PART, trafficLimit: null } })}
        onClick={() => undefined}
      />,
    );

    expect(text()).toContain('plans.unlimited');
  });

  it('grows no second line for a plan of one part', () => {
    render(<TariffCard plan={plan()} onClick={() => undefined} />);

    expect(text()).not.toContain('plans.secondPartTraffic');
  });
});
