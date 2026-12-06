// @vitest-environment jsdom

/**
 * THE PLANET ON THE ENTRY SCREEN: where it stands and what is under it
 * (owner, 06.12.2026).
 *
 * The planet used to stand higher than the sign-in card and the strip of
 * countries sat in the same flex column, so the strip's height pushed the
 * planet up. These cases pin the three things that fixed it:
 *
 *   - the strip is placed on the pane's foot and is NOT in the planet's flow;
 *   - the planet's box is moved by the difference of the card's and the pane's
 *     centres (and kept inside the pane), and is scaled by the operator's size;
 *   - the strip never cuts a card: at most two rows, then «+N».
 *
 * jsdom has no layout, so the rects are supplied; the real picture is measured
 * in a browser (`design/_src/entry-measure.cjs`).
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18next from "i18next";
import { initReactI18next } from "react-i18next";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: query.includes("min-width: 1024px"),
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }),
  });
});

vi.mock("@/lib/branding-provider", () => ({
  useBranding: () => ({ branding: { brandName: "Reiwa" }, themeMode: "dark" }),
}));
vi.mock("@/components/ui/entry-brand-tile", () => ({ EntryBrandTile: () => null }));
vi.mock("@/components/reactbits/originkit/Globe", () => ({ default: () => null }));
vi.mock("@/components/reactbits/originkit/GlobeMesh", () => ({ default: () => null }));
vi.mock("@/components/reactbits/originkit/DitherGlobe", () => ({ default: () => null }));

import { stripCapacity } from "../src/features/auth/entry-place-strip";
import { EntryVisualPane } from "../src/features/auth/entry-visual";
import { DEFAULT_ENTRY_SETTINGS, type EntrySettings } from "../src/lib/entry-settings";
import { en } from "../src/i18n/en";

const PLACES = [
  { code: "FI", city: "Helsinki", pingMs: 38 },
  { code: "TR", city: "Istanbul", pingMs: 62 },
  { code: "ZA", city: null, pingMs: null },
];

const split = (patch: Partial<EntrySettings> = {}): EntrySettings => ({
  ...DEFAULT_ENTRY_SETTINGS,
  format: "split",
  visual: "globe",
  places: PLACES,
  ...patch,
});

let container: HTMLDivElement;
let root: Root;

beforeAll(async () => {
  await i18next.use(initReactI18next).init({
    lng: "en",
    resources: { en: { translation: en } },
    interpolation: { escapeValue: false },
  });
});

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

/** Rects by element: the pane, the card, and the strip when it has one. */
function stubRects(rects: { pane: [number, number, number, number]; card?: [number, number, number, number] }): void {
  const box = ([left, top, width, height]: [number, number, number, number]): DOMRect =>
    ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    if (this.hasAttribute("data-entry-card") && rects.card !== undefined) return box(rects.card);
    if (this.hasAttribute("data-entry-place-strip")) return box([rects.pane[0], rects.pane[1] + rects.pane[3] - 60, rects.pane[2], 60]);
    if (this.parentElement?.hasAttribute("data-entry-visual")) return box(rects.pane);
    return box([0, 0, 0, 0]);
  });
}

function mount(entry: EntrySettings, withCard = true): void {
  act(() => {
    root.render(
      <I18nextProvider i18n={i18next}>
        <main>
          {withCard && <div data-entry-card />}
          <EntryVisualPane entry={entry} />
        </main>
      </I18nextProvider>,
    );
  });
}

const planetBox = (): HTMLElement | null =>
  container.querySelector<HTMLElement>("[data-entry-visual] div.relative[style], [data-entry-visual] div.relative");

describe("the strip of countries", () => {
  it("is on the pane's foot, outside the planet's flow", () => {
    mount(split());
    const strip = container.querySelector("[data-entry-place-strip]");
    expect(strip, "the strip is missing").not.toBeNull();
    expect(strip?.classList.contains("absolute")).toBe(true);
    expect(strip?.classList.contains("bottom-0")).toBe(true);
    const pane = container.querySelector("[data-entry-visual]");
    const flexColumns = pane?.querySelectorAll(".flex-col") ?? [];
    expect(flexColumns.length, "the planet and the strip share a flex column again").toBe(0);
  });

  it("is hidden when the operator turned it off, and the planet stays", () => {
    mount(split({ placeStrip: false }));
    expect(container.querySelector("[data-entry-place-strip]")).toBeNull();
    expect(planetBox()).not.toBeNull();
  });

  it("is shown for a context that predates the switch", () => {
    const legacy = { ...split() } as Partial<EntrySettings>;
    delete legacy.placeStrip;
    delete legacy.planetSize;
    mount(legacy as EntrySettings);
    expect(container.querySelector("[data-entry-place-strip]")).not.toBeNull();
  });

  it("centres its cards", () => {
    mount(split());
    const strip = container.querySelector("[data-entry-place-strip]");
    expect(strip?.classList.contains("justify-center")).toBe(true);
    expect(strip?.classList.contains("flex-wrap")).toBe(true);
  });
});

describe("stripCapacity", () => {
  it("shows everything while it fits in two rows, and counts the rest as «+N»", () => {
    // 512 px pane: (512 − 48 + 8) / 156 → 3 cards a row → 6 in two rows.
    expect(stripCapacity(6, 512)).toEqual({ shown: 6, more: 0 });
    expect(stripCapacity(7, 512)).toEqual({ shown: 5, more: 2 });
    expect(stripCapacity(12, 512)).toEqual({ shown: 5, more: 7 });
  });

  it("never plans less than a row of one card, and shows all when the width is unknown", () => {
    expect(stripCapacity(5, 100)).toEqual({ shown: 1, more: 4 });
    expect(stripCapacity(12, null)).toEqual({ shown: 12, more: 0 });
  });

  it("never exceeds two rows of what the pane holds", () => {
    for (const width of [400, 512, 640, 960, 1280]) {
      const perRow = Math.max(1, Math.floor((width - 48 + 8) / 156));
      for (let total = 1; total <= 12; total += 1) {
        const { shown, more } = stripCapacity(total, width);
        expect(shown + (more > 0 ? 1 : 0), `${total} in ${width}`).toBeLessThanOrEqual(perRow * 2);
        expect(shown + more).toBeGreaterThanOrEqual(total);
      }
    }
  });
});

describe("the planet's box", () => {
  it("is moved level with the card, by the difference of the two centres", () => {
    // Pane centre y = 320; card centre y = 350 → the planet is moved 30 px down.
    stubRects({ pane: [512, 0, 512, 640], card: [100, 250, 360, 200] });
    mount(split({ placeStrip: false }));
    const box = planetBox();
    expect(box?.style.transform).toBe("translateY(30px)");
    // 100%: 78% of the pane, as this screen always had.
    expect(box?.style.height).toBe("499px");
    expect(box?.style.width).toBe("399px");
  });

  it("scales with the operator's size and never outgrows the pane", () => {
    stubRects({ pane: [512, 0, 512, 640], card: [100, 270, 360, 100] });
    mount(split({ placeStrip: false, planetSize: 60 }));
    expect(planetBox()?.style.height).toBe("300px");
    act(() => root.unmount());
    root = createRoot(container);
    mount(split({ placeStrip: false, planetSize: 140 }));
    expect(planetBox()?.style.height).toBe("640px");
    expect(planetBox()?.style.width).toBe("512px");
  });

  it("is kept inside the pane when the card is far from the middle", () => {
    // Card centre 40 px from the top of a 640 px pane; the box is 499 px high,
    // so it can move at most (640 − 499) / 2 = 70.5 px up.
    stubRects({ pane: [512, 0, 512, 640], card: [100, 0, 360, 80] });
    mount(split({ placeStrip: false }));
    const moved = Number.parseInt((planetBox()?.style.transform ?? "").replace(/[^-\d]/g, ""), 10);
    expect(moved).toBeGreaterThanOrEqual(-71);
    expect(moved).toBeLessThanOrEqual(-70);
  });

  it("is made smaller, not moved over the strip, when the sphere would sit on it", () => {
    // The strip's top is at 580 in a 640 px pane; a card centred at 440 leaves
    // 580 − 8 − 440 = 132 px for the radius.
    stubRects({ pane: [512, 0, 512, 640], card: [100, 340, 360, 200] });
    mount(split());
    const height = Number.parseInt(planetBox()?.style.height ?? "0", 10);
    expect(height).toBeLessThan(499);
    expect(height).toBeGreaterThanOrEqual(Math.floor(499 * 0.6));
    expect((height * 0.67) / 2 + 440).toBeLessThanOrEqual(580 - 8 + 1);
  });

  it("keeps the old percentages where nothing can be measured", () => {
    mount(split({ placeStrip: false }));
    const box = planetBox();
    expect(box?.className).toContain("h-[78%]");
    expect(box?.style.transform ?? "").toBe("");
  });
});
