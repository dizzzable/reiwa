// @vitest-environment jsdom

/**
 * «ЦЕНЫ В КАБИНЕТЕ» — the effective monthly rate (owner, 05.12.2026).
 *
 * The tariff card summarises a whole plan, so «от X в месяц» has to mean the
 * CHEAPEST monthly rate across its durations — usually the longest period, not
 * the cheapest total. The two ways this goes quietly wrong are pinned here:
 *
 *   - minimising the TOTAL and then dividing (a three-month plan at 30 wins over
 *     a year at 96 even though the year is cheaper per month);
 *   - printing a «monthly» price for a period shorter than a month, which is not
 *     a monthly rate at all.
 *
 * The period total is asserted alongside: with EMR on it must still be visible
 * unless the operator removed it, because a rate nobody can check is a sales
 * trick.
 */

import { act, type ComponentProps, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Plan, PlanDuration } from "../src/types/api";

const display = vi.hoisted(() => ({ emr: false, showPeriodTotal: true }));

vi.mock("react-i18next", () => ({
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
      priceDisplay: { ...display },
    }),
  };
});

vi.mock("@/lib/card-effect-budget", () => ({
  useCardEffectSlot: () => ({ ref: () => undefined, active: false }),
}));
vi.mock("@/components/reactbits/card-effect-layer", () => ({
  CardEffectLayer: () => null,
}));
vi.mock("@/components/ui/card-watermark", () => ({ CardWatermark: () => null }));

import { TariffCard } from "../src/features/plans/tariff-card";

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function duration(id: string, days: number, price: string): PlanDuration {
  return { id, days, prices: [{ currency: "USD", price }] };
}

function plan(durations: PlanDuration[]): Plan {
  return {
    id: "plan-emr",
    name: "Basic",
    description: null,
    tag: null,
    type: "UNLIMITED",
    availability: "AVAILABLE",
    trafficLimit: null,
    deviceLimit: null,
    trafficLimitStrategy: "NO_RESET",
    orderIndex: 0,
    durations,
  };
}

function render(node: ReactNode): void {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root?.render(node);
  });
}

const text = (): string => container?.textContent ?? "";

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  display.emr = false;
  display.showPeriodTotal = true;
});

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  vi.unstubAllGlobals();
});

describe("TariffCard and the effective monthly rate", () => {
  it("keeps printing the period total when the section is off", () => {
    render(<TariffCard plan={plan([duration("d1", 30, "10.00"), duration("d2", 365, "96.00")])} onClick={() => undefined} />);

    // The shipped card prints the CHEAPEST TOTAL (the month) and the shortest
    // period, not a rate.
    expect(text()).toContain("10.00");
    expect(text()).toContain("plans.fromDuration");
    expect(text()).not.toContain("plans.perMonth");
  });

  it("prints the cheapest monthly RATE, not the cheapest total divided", () => {
    display.emr = true;
    render(<TariffCard plan={plan([duration("d1", 30, "10.00"), duration("d2", 365, "96.00")])} onClick={() => undefined} />);

    // 96.00 / 12 = 8.00 a month — cheaper than 10.00, and the number the card
    // must advertise as «от».
    expect(text()).toContain("8.00");
    expect(text()).not.toContain("10.00 ");
    expect(text()).toContain("plans.perMonth");
    // The total of the winning period stays visible.
    expect(text()).toContain("96.00");
    expect(text()).toContain("plans.forPeriod");
  });

  it("drops the period total when the operator removed it", () => {
    display.emr = true;
    display.showPeriodTotal = false;
    render(<TariffCard plan={plan([duration("d1", 90, "30.00")])} onClick={() => undefined} />);

    expect(text()).toContain("10.00");
    expect(text()).toContain("plans.perMonth");
    expect(text()).not.toContain("30.00 ");
    expect(text()).not.toContain("plans.forPeriod");
  });

  it("has no monthly price for a period shorter than a month", () => {
    display.emr = true;
    render(<TariffCard plan={plan([duration("d1", 7, "4.00")])} onClick={() => undefined} />);

    expect(text()).toContain("4.00");
    expect(text()).not.toContain("plans.perMonth");
    expect(text()).toContain("plans.fromDuration");
  });
});
