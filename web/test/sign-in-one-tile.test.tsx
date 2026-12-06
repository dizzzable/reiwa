// @vitest-environment jsdom

/**
 * ONE TILE FOR EVERYTHING THE VISITOR CAN PRESS (owner, 04.12.2026).
 *
 * The sign-in screen used to put the form on a piece of glass and leave the
 * divider, the providers and the way out underneath it, loose on the operator's
 * background. The owner's note — "чтобы в одном пространстве были все кнопки, в
 * плитке" — and the reference screenshot it came from both show one card that
 * holds everything.
 *
 * Asserted structurally: every press surface and every link on the screen has
 * the `.entry-panel` sheet as an ancestor. A wrapper added around one of them
 * later would leave it outside, which is exactly the regression this guards.
 *
 * Only the network, the canvases and the animation runtime are replaced; the
 * page, the dictionaries and the press components are the real ones.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  login: vi.fn(),
  getPlatformPolicy: vi.fn(async () => ({ emailRegistration: false })),
  getGuestSupportConfig: vi.fn(async () => ({ enabled: true })),
  getLegalDocuments: vi.fn(async () => []),
  // The page builds provider links through these two, so they belong to the
  // module surface this file replaces.
  externalStartPath: (provider: string) => `/api/v1/auth/ext/${provider.toLowerCase()}/start`,
  externalTelegramCallbackPath: () => "/api/v1/auth/ext/telegram/callback",
  getExternalProviders: vi.fn(async () => [
    { provider: "GOOGLE", displayName: "Google", mode: "oidc" },
    { provider: "TELEGRAM", displayName: "Telegram", mode: "oidc" },
  ]),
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
// `motion` is NOT mocked: this file only reads the DOM, and the entrance
// animations leave the elements in place. The press components and the page's
// own motion wrappers stay the real ones.

import SignInPage from "../src/features/auth/sign-in-page";
import { en } from "../src/i18n/en";
import { ru } from "../src/i18n/ru";
import i18next from "i18next";
import { initReactI18next } from "react-i18next";

let container: HTMLDivElement | null = null;
let root: Root | null = null;
let queryClient: QueryClient;

beforeAll(async () => {
  await i18next.use(initReactI18next).init({
    lng: "ru",
    resources: { ru: { translation: ru }, en: { translation: en } },
    interpolation: { escapeValue: false },
  });
});

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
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
});

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
  vi.clearAllMocks();
});

async function settle(): Promise<void> {
  for (let i = 0; i < 8; i += 1) {
    await act(async () => {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    });
  }
}

it("keeps the provider row and the way out on the same sheet as the form", async () => {
  await settle();

  const panel = container?.querySelector(".entry-panel") ?? null;
  expect(panel, "the sign-in sheet is gone").not.toBeNull();

  // The divider and the providers reached the sheet…
  const divider = Array.from(panel?.querySelectorAll("span") ?? []).find(
    (span) => span.textContent === ru.auth.orContinueWith,
  );
  expect(divider, "the «или войдите через» divider did not reach the sheet").toBeDefined();

  const providerLinks = Array.from(panel?.querySelectorAll("a") ?? []).filter((link) =>
    (link.getAttribute("href") ?? "").includes("/auth/ext/"),
  );
  expect(providerLinks.length, "the provider buttons did not reach the sheet").toBeGreaterThan(0);

  // …and so did the way out.
  const support = Array.from(panel?.querySelectorAll("a") ?? []).find(
    (link) => link.getAttribute("href") === "/support/guest",
  );
  expect(support, "the guest-support capsule did not reach the sheet").toBeDefined();
});

it("leaves nothing pressable outside the sheet", async () => {
  await settle();

  const panel = container?.querySelector(".entry-panel") ?? null;
  expect(panel).not.toBeNull();

  // The skip link is the one deliberate exception: it is invisible until
  // focused, sits ahead of the sheet so it is the first Tab stop, and is pinned
  // by `skip-to-content-entry.test.tsx`.
  const all = Array.from(container?.querySelectorAll("a, button") ?? []).filter(
    (element) => !element.hasAttribute("data-skip-link"),
  );
  expect(all.length, "the screen rendered no controls at all").toBeGreaterThan(2);
  const outside = all.filter((element) => !panel?.contains(element));
  expect(
    outside.map((element) => element.textContent?.trim().slice(0, 40)),
    "these controls sit outside the entry sheet",
  ).toEqual([]);
});
