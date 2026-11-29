/**
 * «Главная»: the card of a subscription of TWO PARTS shows two traffic rows.
 *
 * The owner's approved mock, variant A: in place of the single «Трафик ∞» / bar
 * there is one row per part — the operator's caption on the left, the figures
 * on the right, a thin bar under each. A part with no cap gets a dashed line,
 * «∞» and how much went through; a capped one a bar that turns to the warning
 * colour from 80%; a spent one a full bar in the danger colour and «трафик
 * закончился». No «докупить» button: that is «Доп. услуги».
 *
 * And a subscription with no parts keeps EXACTLY the card it had — its markup
 * is compared whole, so a row cannot leak into it.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/operator-time-zone", () => ({ useOperatorTimeZone: () => undefined }));
vi.mock("@/lib/branding-provider", async () => {
  const { DEFAULT_BRANDING } = await import("../src/types/branding");
  return { useBranding: () => ({ branding: DEFAULT_BRANDING, customIcons: [] }) };
});
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    // The key, and what it was given — in a form HTML does not escape.
    t: (key: string, options?: Record<string, unknown>) =>
      options === undefined ? key : `${key}(${Object.values(options).join("|")})`,
  }),
}));

import { SubscriptionCardContent } from "../src/features/dashboard/components/subscription-card";
import { formatGigabytes } from "../src/lib/subscription-parts";
import { getActiveLocale } from "../src/lib/utils";
import type { Subscription, SubscriptionPart } from "../src/types/api";

function part(key: SubscriptionPart["key"], fields: Partial<SubscriptionPart>): SubscriptionPart {
  return { key, label: key, trafficLimit: null, trafficUsed: 0, limited: false, shownInApp: key === "primary", ...fields };
}

function subscription(fields: Record<string, unknown>): Subscription {
  return {
    id: "cmsub0001abcdefghijklmno",
    status: "ACTIVE",
    trafficLimit: null,
    trafficUsed: 47.2,
    deviceLimit: 3,
    expiresAt: null,
    plan: { name: "Unlimited" },
    ...fields,
  } as unknown as Subscription;
}

function card(fields: Record<string, unknown>): string {
  return renderToStaticMarkup(<SubscriptionCardContent subscription={subscription(fields)} />);
}

/** One part's row out of the card's markup — everything up to the next row or the end of the block. */
function row(markup: string, key: SubscriptionPart["key"]): string {
  const from = markup.indexOf(`data-traffic-part="${key}"`);
  expect(from, `no row for the ${key} part`).toBeGreaterThan(-1);
  const next = markup.indexOf("data-traffic-part=", from + 1);
  return markup.slice(from, next === -1 ? undefined : next);
}

const gb = (value: number): string => formatGigabytes(value, getActiveLocale());

const UNLIMITED = part("primary", { label: "Обычные", trafficLimit: null, trafficUsed: 35.2 });
const BYPASS = part("secondary", { label: "🛡 Обход", trafficLimit: 100, trafficUsed: 12 });

describe("the card of a subscription of two parts", () => {
  it("shows two rows, each with the operator's caption and its own figures", () => {
    const markup = card({ parts: [UNLIMITED, BYPASS] });

    expect(markup.match(/data-traffic-part="/g)).toHaveLength(2);
    expect(row(markup, "primary")).toContain("Обычные");
    expect(row(markup, "secondary")).toContain("🛡 Обход");
    expect(row(markup, "secondary")).toContain(`${gb(12)} / ${gb(100)} common.gb`);
    // The primary's row comes first.
    expect(markup.indexOf('data-traffic-part="primary"')).toBeLessThan(markup.indexOf('data-traffic-part="secondary"'));
    // In PLACE of the single line, not under it.
    expect(markup).not.toContain("data-card-traffic-unlimited");
    expect(markup).not.toContain("card.trafficUsed");
    // The rest of the face is where it was.
    expect(markup).toContain("card.expiresOn");
    expect(markup).toContain("card.firstDevice");
  });

  it("a part with no cap: a dashed line, «∞» and how much was used", () => {
    const primary = row(card({ parts: [UNLIMITED, BYPASS] }), "primary");

    expect(primary).toContain("data-traffic-part-unlimited");
    expect(primary).toContain('data-traffic-part-tone="calm"');
    expect(primary).toContain("border-dashed");
    expect(primary).toContain("lucide-infinity");
    expect(primary).toContain(`${gb(35.2)} common.gb`);
    // The words behind the sign, for a screen reader.
    expect(primary).toContain(`<span class="sr-only">subscriptionParts.unlimitedUsed(${gb(35.2)} common.gb)</span>`);
    // No bar: nothing has a width to fill.
    expect(primary).not.toContain("width:");
  });

  it("a part with no cap and usage unknown says «∞» alone, never a zero", () => {
    const primary = row(card({ parts: [{ ...UNLIMITED, trafficUsed: null }, BYPASS] }), "primary");

    expect(primary).toContain('<span class="sr-only">subscriptionParts.unlimited</span>');
    expect(primary).not.toContain("common.gb");
  });

  it("a capped part: a bar as full as it is used, calm under 80% and in the warning colour from it", () => {
    const calm = row(card({ parts: [UNLIMITED, BYPASS] }), "secondary");
    expect(calm).toContain('data-traffic-part-tone="calm"');
    expect(calm).toContain("width:12%");
    expect(calm).not.toContain("--card-warning");
    expect(calm).not.toContain("border-dashed");

    const hot = row(card({ parts: [UNLIMITED, { ...BYPASS, trafficUsed: 91 }] }), "secondary");
    expect(hot).toContain('data-traffic-part-tone="warning"');
    expect(hot).toContain("width:91%");
    expect(hot).toContain("bg-[color:var(--card-warning)]");
    expect(hot).not.toContain("subscriptionParts.spent");
  });

  it("a spent part: a full bar in the danger colour and «трафик закончился» — and no way to buy from the card", () => {
    const markup = card({ parts: [UNLIMITED, { ...BYPASS, trafficUsed: 100 }] });
    const spent = row(markup, "secondary");

    expect(spent).toContain('data-traffic-part-tone="spent"');
    expect(spent).toContain("subscriptionParts.spent");
    expect(spent).toContain("width:100%");
    expect(spent).toContain("bg-[color:var(--card-danger)]");
    // Only the bar is red. The words keep the card's own text colour — the one
    // checked against the operator's artwork; red on the default green was 2:1.
    expect(spent).not.toContain("text-[color:var(--card-danger)]");
    // The figures give way to the words on a phone-wide card and come back
    // where the card has room for both (a container query, not the viewport).
    expect(spent).toMatch(/class="[^"]*\bhidden @sm:inline\b[^"]*">100 \/ 100 common\.gb</);
    // The other part is untouched by it: its servers still work.
    expect(row(markup, "primary")).toContain('data-traffic-part-tone="calm"');
    expect(markup).not.toContain("<button");
    expect(markup).not.toContain("<a ");
  });

  it("the panel's `limited` is spent too, before the figures reach the cap", () => {
    const spent = row(card({ parts: [UNLIMITED, { ...BYPASS, trafficUsed: 97.5, limited: true }] }), "secondary");

    expect(spent).toContain('data-traffic-part-tone="spent"');
    expect(spent).toContain("subscriptionParts.spent");
    expect(spent).toContain("width:100%");
  });

  it("both parts capped: two bars, each counting its own", () => {
    const markup = card({
      parts: [{ ...UNLIMITED, trafficLimit: 200, trafficUsed: 48 }, { ...BYPASS, trafficUsed: 91 }],
    });

    expect(row(markup, "primary")).toContain("width:24%");
    expect(row(markup, "primary")).toContain(`${gb(48)} / ${gb(200)} common.gb`);
    expect(row(markup, "secondary")).toContain("width:91%");
    expect(markup).not.toContain("data-traffic-part-unlimited");
  });

  it("a part the operator gave no caption is numbered, so the two can still be told apart", () => {
    const markup = card({ parts: [{ ...UNLIMITED, label: "" }, { ...BYPASS, label: "  " }] });

    expect(row(markup, "primary")).toContain("subscriptionParts.primary");
    expect(row(markup, "secondary")).toContain("subscriptionParts.secondary");
  });
});

describe("a subscription of one part keeps exactly the card it had", () => {
  it.each([
    ["unlimited", { trafficLimit: null }],
    ["capped", { trafficLimit: 100, trafficUsed: 10, expiresAt: "2030-01-01T00:00:00Z" }],
  ])("%s: no rows, and anything that is not two well-formed parts changes nothing", (_name, fields) => {
    const plain = card(fields);

    expect(plain).not.toContain("data-traffic-part");
    expect(card({ ...fields, parts: undefined })).toBe(plain);
    expect(card({ ...fields, parts: [] })).toBe(plain);
    expect(card({ ...fields, parts: [UNLIMITED] })).toBe(plain);
    expect(card({ ...fields, parts: [UNLIMITED, { ...BYPASS, trafficLimit: "100" }] })).toBe(plain);
  });
});
