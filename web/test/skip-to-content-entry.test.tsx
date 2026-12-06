// @vitest-environment jsdom

/**
 * «ПЕРЕЙТИ К СОДЕРЖИМОМУ» ON THE ENTRY SCREENS.
 *
 * The entry screens (sign-in, registration, recovery, claim, finish-setup,
 * password change and reset, the saved-credentials sheet) share one layout: an
 * `entry-scroller` that holds a decorative background and the screen's column.
 * The column is the screen's `<main>` landmark and the skip link is the
 * scroller's first child, so it is the first Tab stop.
 *
 * Two halves:
 *   1. `/sign-in` is RENDERED with the real dictionaries: the skip link comes
 *      first, carries the Russian and the English label, and lands on `<main>`.
 *   2. Every other screen with that layout is checked from its source. The
 *      screens are DISCOVERED (every `features/auth/*.tsx` that renders an
 *      `entry-scroller`), so a new entry screen without the link is a named
 *      failure, and an anti-emptiness count keeps a broken discovery from
 *      passing by checking nothing.
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  login: vi.fn(),
  getPlatformPolicy: vi.fn(async () => ({ emailRegistration: false })),
  getGuestSupportConfig: vi.fn(async () => ({ enabled: true })),
  getLegalDocuments: vi.fn(async () => []),
  externalStartPath: (provider: string) => `/api/v1/auth/ext/${provider.toLowerCase()}/start`,
  externalTelegramCallbackPath: () => "/api/v1/auth/ext/telegram/callback",
  getExternalProviders: vi.fn(async () => []),
  registerUser: vi.fn(),
  checkUsername: vi.fn(),
}));

vi.hoisted(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  if (typeof window !== "undefined" && typeof window.matchMedia !== "function") {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        addListener: () => undefined,
        removeListener: () => undefined,
      }),
    });
  }
});

vi.mock("@/lib/api-client", () => api);
vi.mock("@/hooks/use-session", () => ({
  useSession: () => ({ session: null, isLoading: false, isAuthenticated: false }),
  SESSION_QUERY_KEY: ["session"],
}));
vi.mock("@/lib/branding-provider", () => ({
  useBranding: () => ({ botUsername: "reiwa_bot", emailEnabled: false, branding: { brandName: "Reiwa" } }),
}));
vi.mock("@/components/ui/entry-background", () => ({ EntryBackground: () => null }));
vi.mock("@/components/ui/entry-brand-tile", () => ({ EntryBrandTile: () => null }));

import i18next from "i18next";
import { initReactI18next } from "react-i18next";

import { MAIN_CONTENT_ID } from "../src/components/layout/skip-to-content-link";
import SignInPage from "../src/features/auth/sign-in-page";
import { en } from "../src/i18n/en";
import { ru } from "../src/i18n/ru";

const HERE = dirname(fileURLToPath(import.meta.url));
const AUTH_DIR = join(HERE, "..", "src", "features", "auth");

/** What the browser puts in the Tab order, in document order. */
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

let container: HTMLDivElement | null = null;
let root: Root | null = null;

beforeAll(async () => {
  await i18next.use(initReactI18next).init({
    lng: "ru",
    resources: { ru: { translation: ru }, en: { translation: en } },
    interpolation: { escapeValue: false },
  });
});

afterEach(async () => {
  if (root) act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
  vi.clearAllMocks();
  await i18next.changeLanguage("ru");
});

async function renderSignIn(): Promise<HTMLDivElement> {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const host = document.createElement("div");
  container = host;
  document.body.append(host);
  root = createRoot(host);
  act(() => {
    root?.render(
      <QueryClientProvider client={queryClient}>
        <I18nextProvider i18n={i18next}>
          <MemoryRouter initialEntries={["/sign-in"]}>
            <SignInPage />
          </MemoryRouter>
        </I18nextProvider>
      </QueryClientProvider>,
    );
  });
  for (let i = 0; i < 8; i += 1) {
    await act(async () => {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    });
  }
  return host;
}

describe("the sign-in screen", () => {
  it("starts the Tab order with the skip link, in Russian", async () => {
    const host = await renderSignIn();
    const focusable = Array.from(host.querySelectorAll<HTMLElement>(FOCUSABLE));
    expect(focusable.length, "the screen rendered nothing focusable").toBeGreaterThan(1);
    expect(focusable[0].hasAttribute("data-skip-link"), "the first Tab stop is not the skip link").toBe(true);
    expect(focusable[0].textContent).toBe("Перейти к содержимому");
    expect(focusable[0].getAttribute("href")).toBe(`#${MAIN_CONTENT_ID}`);
  });

  it("says it in English to an English reader", async () => {
    await i18next.changeLanguage("en");
    const host = await renderSignIn();
    expect(host.querySelector("[data-skip-link]")?.textContent).toBe("Skip to content");
  });

  it("lands on the <main> that holds the form", async () => {
    const host = await renderSignIn();
    const main = host.querySelector("main");
    expect(main?.id).toBe(MAIN_CONTENT_ID);
    expect(main?.getAttribute("tabindex")).toBe("-1");
    expect(main?.querySelector("form"), "the form is outside the landmark").not.toBeNull();

    const link = host.querySelector<HTMLAnchorElement>("[data-skip-link]")!;
    expect(main?.contains(link), "the skip link sits inside what it skips to").toBe(false);
    const click = new MouseEvent("click", { bubbles: true, cancelable: true });
    act(() => {
      link.dispatchEvent(click);
    });
    expect(click.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(main);
  });
});

/** Source of every auth screen that uses the entry layout, by file name. */
function entryScreens(): ReadonlyArray<readonly [string, string]> {
  return readdirSync(AUTH_DIR)
    .filter((file) => file.endsWith(".tsx"))
    .map((file) => [file, readFileSync(join(AUTH_DIR, file), "utf8")] as const)
    .filter(([, source]) => source.includes("entry-scroller"));
}

describe("every entry screen", () => {
  it("is found at all", () => {
    // Nine on 2026-11-21: sign-in, register, recover, recover-subscription,
    // claim, finish-setup, change-password, reset-password, save-credentials.
    expect(entryScreens().length).toBeGreaterThanOrEqual(9);
  });

  it.each(entryScreens().map(([file, source]) => ({ file, source })))(
    "$file opens its scroller with the skip link and marks its column as <main>",
    ({ source }) => {
      expect(source).toMatch(/entry-scroller[^\n]*">\r?\n\s*<SkipToContentLink \/>/);
      expect(source).toMatch(/<(motion\.)?main\b[^>]*\bid=\{MAIN_CONTENT_ID\}[^>]*\btabIndex=\{-1\}/);
    },
  );
});
