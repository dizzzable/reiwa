import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

/**
 * D6 — the service worker's last-resort offline page speaks both languages.
 *
 * `sw.ts` returned one hardcoded English paragraph, so a Russian-speaking
 * subscriber — the owner's audience — was told the app was offline in a language
 * they may not read, on the one screen where no dictionary is loaded and no
 * session exists to ask which language they chose.
 *
 * The service worker cannot load the dictionaries, so the page carries both
 * languages, each tagged with its own `lang`. There is no inline script: a
 * strict CSP must not be able to turn the only control into a dead one.
 */

const SW = readFileSync(new URL("../src/sw.ts", import.meta.url), "utf8");

describe("the offline fallback page", () => {
  it("carries a Russian and an English line, each tagged with its own lang", () => {
    expect(SW).toContain('lang="ru"');
    expect(SW).toContain('lang="en"');
    expect(SW).toContain("Нет подключения");
    expect(SW).toContain("The app is not available offline");
  });

  it("offers a way back in both languages without a script", () => {
    expect(SW).toContain('href="" lang="ru"');
    expect(SW).toContain('href="" lang="en"');
    expect(SW).not.toContain("onclick=");
  });

  it("is still an HTML document served as such", () => {
    expect(SW).toContain("text/html; charset=utf-8");
    expect(SW).toContain("<!DOCTYPE html>");
  });
});
