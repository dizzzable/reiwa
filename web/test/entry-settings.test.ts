// @vitest-environment node

/**
 * The panel's «Экран входа» section, read by the cabinet — `resolveEntrySettings`.
 *
 * The reader is TOTAL on purpose: the public-config guard is all-or-nothing, so
 * one refused value would throw away the operator's whole branding snapshot.
 * These cases pin that down: nothing an operator (or a hand-edited column) can
 * send produces a throw or an out-of-range value.
 */
import { describe, expect, it } from "vitest";

import { DEFAULT_ENTRY_SETTINGS, resolveEntrySettings } from "../src/lib/entry-settings";

describe("resolveEntrySettings", () => {
  it("answers the shipped screen for nothing at all", () => {
    expect(resolveEntrySettings(undefined)).toEqual(DEFAULT_ENTRY_SETTINGS);
    expect(resolveEntrySettings(null)).toEqual(DEFAULT_ENTRY_SETTINGS);
    expect(resolveEntrySettings("nonsense")).toEqual(DEFAULT_ENTRY_SETTINGS);
    expect(resolveEntrySettings([])).toEqual(DEFAULT_ENTRY_SETTINGS);
  });

  it("reads every switch of the entry screen", () => {
    expect(
      resolveEntrySettings({
        showLogo: false,
        showSubtitle: false,
        showCreateAccount: false,
        showProviders: false,
        showSupport: false,
        showMarkers: false,
        showRoutes: true,
      }),
    ).toMatchObject({
      showLogo: false,
      showSubtitle: false,
      showCreateAccount: false,
      showProviders: false,
      showSupport: false,
      showMarkers: false,
      showRoutes: true,
    });
  });

  it("keeps the classic centred screen unless the panel asks for the pair", () => {
    expect(resolveEntrySettings({}).format).toBe("classic");
    expect(resolveEntrySettings({ format: "panels" }).format).toBe("classic");
    expect(resolveEntrySettings({ format: "split", side: "middle" }).side).toBe("left");
    expect(resolveEntrySettings({ visual: "video" }).visual).toBe("none");
  });

  it("does not animate routes on its own", () => {
    // The routes are an opt-in: an install that never opened the section must
    // not start a second animated scene on the login route.
    expect(resolveEntrySettings({}).showRoutes).toBe(false);
  });

  it("keeps today's planet: full size, with the strip of countries under it", () => {
    expect(resolveEntrySettings({}).planetSize).toBe(100);
    expect(resolveEntrySettings({}).placeStrip).toBe(true);
    // An older panel sends neither key: the section still reads whole.
    const older = resolveEntrySettings({ format: "split", visual: "globe", showMarkers: false });
    expect(older.planetSize).toBe(100);
    expect(older.placeStrip).toBe(true);
  });

  it("reads the planet's size only as a whole percent from 60 to 140", () => {
    expect(resolveEntrySettings({ planetSize: 60 }).planetSize).toBe(60);
    expect(resolveEntrySettings({ planetSize: 140 }).planetSize).toBe(140);
    for (const refused of [59, 141, 99.5, "120", null, Number.NaN]) {
      expect(resolveEntrySettings({ planetSize: refused }).planetSize, String(refused)).toBe(100);
    }
  });

  it("takes the strip off only for an explicit false", () => {
    expect(resolveEntrySettings({ placeStrip: false }).placeStrip).toBe(false);
    expect(resolveEntrySettings({ placeStrip: "no" }).placeStrip).toBe(true);
    expect(resolveEntrySettings({ placeStrip: 0 }).placeStrip).toBe(true);
  });

  it("accepts a media source only when a browser may load it", () => {
    expect(
      resolveEntrySettings({
        visual: "media",
        mediaUrl: "https://cdn.example/entry.webp",
      }).mediaUrl,
    ).toBe("https://cdn.example/entry.webp");

    expect(
      resolveEntrySettings({ visual: "media", mediaUrl: "javascript:alert(1)" }).mediaUrl,
    ).toBeNull();
    expect(
      resolveEntrySettings({ visual: "media", mediaUrl: "data:text/html,<script>" }).mediaUrl,
    ).toBeNull();
    // A source without a media pane is not carried into the render at all.
    expect(
      resolveEntrySettings({ visual: "brand", mediaUrl: "https://cdn.example/a.mp4" }).mediaUrl,
    ).toBeNull();
  });

  it("keeps a file the panel uploaded itself, and refuses anything that only looks like one", () => {
    // «Загрузить файл» returns `/uploads/branding/<random>.<ext>`; the cabinet
    // relays that path from its own origin, video included — dropping it here
    // would show an empty pane right after a successful upload.
    expect(
      resolveEntrySettings({ visual: "media", mediaUrl: "/uploads/branding/a1b2c3.mp4" }).mediaUrl,
    ).toBe("/uploads/branding/a1b2c3.mp4");

    for (const refused of [
      "/uploads/branding/../secret.mp4",
      "/uploads/branding/nested/a.mp4",
      "/uploads/branding/a.exe",
      "/uploads/other/a.mp4",
    ]) {
      expect(resolveEntrySettings({ visual: "media", mediaUrl: refused }).mediaUrl, refused).toBeNull();
    }
  });

  it("reads the name and route colours, and refuses anything but #rrggbb", () => {
    expect(resolveEntrySettings({ labelColor: "#FFD166", routeColor: "#00ff00" })).toMatchObject({
      labelColor: "#ffd166",
      routeColor: "#00ff00",
    });

    expect(resolveEntrySettings({ labelColor: "red", routeColor: "#12345" })).toMatchObject({
      labelColor: null,
      routeColor: null,
    });
    expect(resolveEntrySettings({}).labelColor).toBeNull();
    expect(resolveEntrySettings({}).routeColor).toBeNull();
  });

  it("reads the operator's places: a code, a city and a bounded latency", () => {
    expect(
      resolveEntrySettings({
        places: [
          { code: "fi", city: "Хельсинки", pingMs: 24 },
          { code: "FI", city: "duplicate", pingMs: 1 },
          { code: "XXX", city: "no country", pingMs: 5 },
          { code: "TR", city: "  ", pingMs: 90000 },
        ],
      }).places,
    ).toEqual([
      { code: "FI", city: "Хельсинки", pingMs: 24 },
      // A blank city is «the country's own name», and an out-of-range latency is
      // no latency — neither is repaired into something the screen cannot mean.
      { code: "TR", city: null, pingMs: null },
    ]);
    // Empty is the shipped set, not "no markers at all".
    expect(resolveEntrySettings({}).places).toEqual([]);
    expect(resolveEntrySettings({ places: "FI" }).places).toEqual([]);
  });

  it("reads the route speed, defaulting to normal", () => {
    expect(resolveEntrySettings({ routeSpeed: "fast" }).routeSpeed).toBe("fast");
    expect(resolveEntrySettings({ routeSpeed: "warp" }).routeSpeed).toBe("normal");
    expect(resolveEntrySettings({}).routeSpeed).toBe("normal");
  });

  it("keeps the scrim inside the range the panel can produce", () => {
    expect(resolveEntrySettings({ mediaScrim: 60 }).mediaScrim).toBe(60);
    expect(resolveEntrySettings({ mediaScrim: 300 }).mediaScrim).toBe(35);
    expect(resolveEntrySettings({ mediaScrim: -5 }).mediaScrim).toBe(35);
    expect(resolveEntrySettings({ mediaScrim: 12.5 }).mediaScrim).toBe(35);
  });

  it("trims the operator's words and reads a blank one as the cabinet's own", () => {
    expect(resolveEntrySettings({ title: "  Вход  " }).title).toBe("Вход");
    expect(resolveEntrySettings({ title: "   " }).title).toBeNull();
    expect(resolveEntrySettings({ subtitle: 42 }).subtitle).toBeNull();
  });
});
