// @vitest-environment jsdom

/**
 * Premium (custom) emoji on the tariff card.
 *
 * The operator types `:slug:` shortcodes into a plan's name and description —
 * the panel's emoji picker writes exactly that — and the cabinet already
 * replaces them in notifications and in the plan's icon. The name and the
 * description were rendered as raw text, so the customer saw `:decoration_pack2_73:`
 * on the tariff card. Both are covered here: a fix for the description alone
 * would leave the same bug one line above.
 */

import { act, type ComponentProps, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Plan } from "../src/types/api";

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

vi.mock("@/lib/api-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/lib/api-client")>();
  return {
    ...actual,
    getCustomEmojiPacks: async () => [
      {
        id: "pack-1",
        name: "Decoration",
        emojis: [
          {
            slug: "decoration_pack2_73",
            name: "Spark",
            imageUrl: "data:image/gif;base64,R0lGODlhAQABAAAAACw=",
            fallback: "✨",
          },
        ],
      },
    ],
  };
});

import { TariffCard } from "../src/features/plans/tariff-card";

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function plan(overrides: Partial<Plan> = {}): Plan {
  return {
    id: "plan-emoji",
    name: "Premium",
    description: null,
    tag: null,
    type: "UNLIMITED",
    availability: "AVAILABLE",
    trafficLimit: null,
    deviceLimit: 2,
    trafficLimitStrategy: "NO_RESET",
    orderIndex: 0,
    durations: [{ id: "d1", days: 30, prices: [{ currency: "USD", price: "5.00" }] }],
    ...overrides,
  };
}

async function render(node: ReactNode): Promise<void> {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() => {
    root?.render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
  });
  // Let the packs query answer and the card re-render.
  for (let i = 0; i < 10; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  vi.unstubAllGlobals();
});

describe("TariffCard custom emoji", () => {
  it("draws the operator's emoji in the description instead of its shortcode", async () => {
    await render(
      <TariffCard
        plan={plan({ description: "Безлимит · 2 устройства :decoration_pack2_73:" })}
        onClick={() => undefined}
      />,
    );

    const text = container?.textContent ?? "";
    expect(text).toContain("Безлимит · 2 устройства");
    expect(text).not.toContain(":decoration_pack2_73:");
    expect(container?.querySelector('img[alt="✨"]')).not.toBeNull();
  });

  it("draws it in the name too — the same bug, one line above", async () => {
    await render(
      <TariffCard plan={plan({ name: "PREMIUM :decoration_pack2_73:" })} onClick={() => undefined} />,
    );

    const text = container?.textContent ?? "";
    expect(text).toContain("PREMIUM");
    expect(text).not.toContain(":decoration_pack2_73:");
    expect(container?.querySelector('img[alt="✨"]')).not.toBeNull();
  });

  it("leaves ordinary text alone: no shortcode, no emoji request", async () => {
    await render(
      <TariffCard
        plan={plan({ name: "Basic", description: "Обычное описание без эмодзи" })}
        onClick={() => undefined}
      />,
    );

    expect(container?.textContent ?? "").toContain("Обычное описание без эмодзи");
    expect(container?.querySelector("img")).toBeNull();
  });
});
