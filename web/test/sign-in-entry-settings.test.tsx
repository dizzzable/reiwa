// @vitest-environment jsdom

/**
 * «ЭКРАН ВХОДА» FROM THE PANEL (owner, 04.12.2026): the branding section lets an
 * operator take blocks off the cabinet's sign-in screen, replace its two texts
 * and change the sheet. The panel sends the whole object; the cabinet re-states
 * it field by field (`lib/entry-settings.ts`) and this file proves that each
 * value is OBEYED where a customer can see it.
 *
 * Two rules are not preferences and are asserted as such:
 *   - «Создать аккаунт» goes away when registration is closed, whatever the
 *     section says — a link into a closed form is a dead end;
 *   - a panel that never sent the section draws exactly the shipped screen.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  entry: undefined as Record<string, unknown> | undefined,
  registrationBlocked: false,
}));

const api = vi.hoisted(() => ({
  login: vi.fn(),
  getPlatformPolicy: vi.fn(async () => ({ emailRegistration: false })),
  getGuestSupportConfig: vi.fn(async () => ({ enabled: true })),
  getLegalDocuments: vi.fn(async () => []),
  externalStartPath: (provider: string) => `/api/v1/auth/ext/${provider.toLowerCase()}/start`,
  externalTelegramCallbackPath: () => "/api/v1/auth/ext/telegram/callback",
  // The namespace maps the wire's `{ providers }` to a bare array — the query
  // in `ExternalAuthButtons` types it as `PublicExternalProvider[]`.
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
vi.mock("@/lib/use-access-mode", () => ({
  useAccessMode: () => ({
    mode: "PUBLIC",
    registrationBlocked: state.registrationBlocked,
    emailRegistration: false,
    purchasesBlocked: false,
    restricted: false,
    isLoading: false,
  }),
}));
vi.mock("@/lib/branding-provider", () => ({
  useBranding: () => ({
    botUsername: "reiwa_bot",
    emailEnabled: false,
    branding: { brandName: "Reiwa" },
    entry: {
      showLogo: true,
      showSubtitle: true,
      title: null,
      subtitle: null,
      showCreateAccount: true,
      showProviders: true,
      showSupport: true,
      sheet: "glass",
      width: "medium",
      density: "regular",
      ...(state.entry ?? {}),
    },
  }),
}));
vi.mock("@/components/ui/entry-background", () => ({ EntryBackground: () => null }));
vi.mock("@/components/ui/entry-brand-tile", () => ({ EntryBrandTile: () => null }));

import SignInPage from "../src/features/auth/sign-in-page";
import i18next from "i18next";
import { initReactI18next } from "react-i18next";
import { en } from "../src/i18n/en";
import { ru } from "../src/i18n/ru";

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
});

/**
 * Mounts the page with whatever `state` holds RIGHT NOW. Deliberately not in
 * `beforeEach`: each case sets the panel's section first, and a render that
 * happened before that would test the shipped screen instead.
 */
function mount(): void {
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
}

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
  state.entry = undefined;
  state.registrationBlocked = false;
  vi.clearAllMocks();
});

async function settle(): Promise<void> {
  for (let i = 0; i < 8; i += 1) {
    await act(async () => {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    });
  }
}

const text = (): string => container?.textContent ?? "";
const links = (): HTMLAnchorElement[] => Array.from(container?.querySelectorAll("a") ?? []);

it("draws the shipped screen when the panel sent no section at all", async () => {
  mount();
  await settle();

  expect(container?.querySelector(".entry-panel"), "the sheet is gone").not.toBeNull();
  expect(text()).toContain(ru.auth.signInTitle);
  expect(text()).toContain(ru.auth.signInDescription);
  expect(text()).toContain(ru.auth.orContinueWith, "the providers disappeared on their own");
  expect(text()).toContain(ru.auth.createAccount, "the create-account link disappeared on its own");
  expect(links().some((link) => link.getAttribute("href") === "/support/guest")).toBe(true);
});

it("takes the providers, the support capsule and the create-account link off the screen", async () => {
  state.entry = { showProviders: false, showSupport: false, showCreateAccount: false };
  mount();
  await settle();

  expect(text(), "the divider survived").not.toContain(ru.auth.orContinueWith);
  expect(
    links().some((link) => (link.getAttribute("href") ?? "").includes("/auth/ext/")),
    "a provider link survived",
  ).toBe(false);
  expect(
    links().some((link) => link.getAttribute("href") === "/support/guest"),
    "the support capsule survived",
  ).toBe(false);
  expect(text(), "the create-account link survived").not.toContain(ru.auth.createAccount);
  // The recovery link stays: it is not part of the section's switches.
  expect(text()).toContain(ru.auth.forgotPasswordButton);
});

it("hides the create-account link when registration is closed, whatever the section says", async () => {
  state.registrationBlocked = true;
  mount();
  await settle();

  expect(text(), "a closed registration still offered a way in").not.toContain(ru.auth.createAccount);
  expect(text(), "the recovery link was taken with it").toContain(ru.auth.forgotPasswordButton);
});

it("uses the operator's own heading and line, and drops them when asked", async () => {
  state.entry = { title: "Вход в личный кабинет", subtitle: "Только для клиентов" };
  mount();
  await settle();
  expect(text()).toContain("Вход в личный кабинет");
  expect(text()).toContain("Только для клиентов");
  expect(text()).not.toContain(ru.auth.signInTitle);

  state.entry = { showSubtitle: false };
  mount();
  await settle();
  expect(text(), "the line under the heading survived").not.toContain(ru.auth.signInDescription);
  expect(text()).toContain(ru.auth.signInTitle);
});

it("paints no sheet at all when the operator chose «без плитки»", async () => {
  state.entry = { sheet: "none" };
  mount();
  await settle();

  expect(container?.querySelector(".entry-panel"), "the glass survived").toBeNull();
  // The form is still there — only the glass is gone.
  expect(container?.querySelector("input[name='username']")).not.toBeNull();
});
