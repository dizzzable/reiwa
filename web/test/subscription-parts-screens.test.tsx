/**
 * EVERY SCREEN THAT SHOWS A SUBSCRIPTION'S TRAFFIC SHOWS BOTH PARTS.
 *
 * A subscription of two parts has two traffic counters, and a screen that kept
 * printing the one figure would tell a customer whose second part has run out
 * that their traffic is «Безлимит». The home card and the connect screen have
 * their own specs (`subscription-card-parts`, `connect-page-composition`), and
 * so does the limits dialog under the devices (`devices-limits-dialog-parts`).
 * These are the other two places:
 *
 *   - the subscription page's «Трафик» tile,
 *   - the picker tile of renewal / upgrade / add-ons — the card's mirror.
 *
 * Each draws the same rows from the same reader, and each keeps what it showed
 * before for a subscription with no parts — the controls.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { ActionPolicy, Subscription, SubscriptionPart } from "../src/types/api";

const queryState = vi.hoisted(() => ({ subscription: null as unknown }));

vi.mock("@tanstack/react-query", () => ({
  useQuery: ({ queryKey }: { queryKey: readonly unknown[] }) =>
    queryKey[0] === "subscription"
      ? { data: queryState.subscription, isLoading: false }
      : queryKey[0] === "subscriptions"
        ? { data: { subscriptions: [] }, isLoading: false, isFetched: true }
        : { data: { canBuy: false, canRenew: true, canUpgrade: true, canTrial: false } satisfies ActionPolicy, isLoading: false },
}));
vi.mock("react-router", () => ({ useNavigate: () => vi.fn() }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) =>
      options === undefined ? key : `${key}(${Object.values(options).join("|")})`,
  }),
}));
vi.mock("@/lib/operator-time-zone", () => ({ useOperatorTimeZone: () => undefined }));
vi.mock("@/lib/branding-provider", async () => {
  const { DEFAULT_BRANDING } = await import("../src/types/branding");
  // No live effect: these cases are about the text on the tile, not its artwork.
  return { useBranding: () => ({ branding: { ...DEFAULT_BRANDING, cardEffect: "NONE" }, customIcons: [] }) };
});

import { SubscriptionSelectCard } from "../src/components/subscription/subscription-select-card";
import SubscriptionPage from "../src/features/subscription/subscription-page";

const PARTS: SubscriptionPart[] = [
  { key: "primary", label: "Обычные", trafficLimit: null, trafficUsed: 35, limited: false, shownInApp: true },
  { key: "secondary", label: "🛡 Обход", trafficLimit: 100, trafficUsed: 91, limited: false, shownInApp: false },
];

function subscription(fields: Partial<Subscription> = {}): Subscription {
  return {
    id: "cmsub0001abcdefghijklmno",
    status: "ACTIVE",
    isTrial: false,
    userRemnaId: null,
    profileName: "rz_login_sub",
    trafficLimit: null,
    trafficUsed: 126,
    deviceLimit: 3,
    expiresAt: "2099-01-01T00:00:00.000Z",
    url: "https://sub.example.test/s/AbC123",
    plan: { id: "plan-1", name: "Plan", type: "BOTH" },
    createdAt: "2026-01-01T00:00:00.000Z",
    ...fields,
  };
}

/** The rows' keys and tones, in the order they are drawn. */
function rows(markup: string): string[] {
  return [...markup.matchAll(/data-traffic-part="(\w+)" data-traffic-part-tone="(\w+)"/g)].map(
    ([, key, tone]) => `${key}:${tone}`,
  );
}

describe("the subscription page", () => {
  function page(sub: Subscription): string {
    queryState.subscription = sub;
    return renderToStaticMarkup(<SubscriptionPage />);
  }

  it("shows a row per part under «Трафик», across the block's full width", () => {
    const markup = page(subscription({ parts: PARTS }));

    expect(rows(markup)).toEqual(["primary:calm", "secondary:warning"]);
    expect(markup).toContain("Обычные");
    expect(markup).toContain("🛡 Обход");
    expect(markup).toContain("91 / 100 common.gb");
    expect(markup).toMatch(/class="col-span-2[^"]*"><p[^>]*>subscription\.traffic<\/p><div[^>]*data-traffic-parts/);
    // On the theme's own surface the brand colour is the ink, which stays
    // visible on a light theme, and the warning is a fixed amber.
    expect(markup).toContain("bg-(--brand-ink)/15");
    expect(markup).toContain("bg-amber-500");
    // Not the subscription's single figure, which would read «Безлимит» here.
    expect(markup).not.toContain("subscription.unlimited");
  });

  it("a spent part says so in words that follow the scheme, with its figures only where there is room", () => {
    const markup = page(subscription({ parts: [PARTS[0], { ...PARTS[1], trafficUsed: 100 }] }));

    expect(rows(markup)).toEqual(["primary:calm", "secondary:spent"]);
    expect(markup).toMatch(/class="[^"]*text-red-600 dark:text-red-400[^"]*"[^>]*>subscriptionParts\.spent</);
    expect(markup).toMatch(/class="[^"]*\bhidden sm:inline\b[^"]*">100 \/ 100 common\.gb</);
  });

  it("control: a subscription without parts keeps its one figure", () => {
    const markup = page(subscription());

    expect(rows(markup)).toEqual([]);
    expect(markup).toContain("subscription.unlimited");
    expect(markup).not.toContain("col-span-2");
  });

  it("offers no «open in a browser» for the merged link: a browser there is sent back to the cabinet", () => {
    const merged = "https://cabinet.example.test/sub/m/Zk3_q-7XbT0aYw9LmN2pQr5sUv8xC1dE";
    const markup = page(subscription({ parts: PARTS, url: merged, mergedLinkToken: "Zk3_q-7XbT0aYw9LmN2pQr5sUv8xC1dE" }));

    // The link is still shown, to copy.
    expect(markup).toContain(merged);
    expect(markup).not.toContain(`href="${merged}"`);
    // Control: Remnawave's own link has a page behind it, and keeps its way there.
    expect(page(subscription())).toContain('href="https://sub.example.test/s/AbC123"');
  });
});

describe("the picker tile of renewal, upgrade and add-ons", () => {
  function tile(sub: Subscription): string {
    return renderToStaticMarkup(
      <SubscriptionSelectCard subscription={sub} selected={false} onSelect={() => undefined} control="radio" />,
    );
  }

  it("shows a row per part, as the card it mirrors does", () => {
    const markup = tile(subscription({ parts: [PARTS[0], { ...PARTS[1], trafficUsed: 100 }] }));

    expect(rows(markup)).toEqual(["primary:calm", "secondary:spent"]);
    expect(markup).toContain("🛡 Обход");
    expect(markup).toContain("subscriptionParts.spent");
    // In place of the tile's own traffic line.
    expect(markup).not.toContain("subscriptionPicker.traffic");
  });

  it("control: a subscription without parts keeps the tile's own line", () => {
    const markup = tile(subscription());

    expect(rows(markup)).toEqual([]);
    expect(markup).toContain("subscriptionPicker.traffic");
    expect(markup).toContain("subscriptionPicker.unlimited");
  });
});
