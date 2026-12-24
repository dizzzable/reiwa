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
  if (typeof window !== "undefined") {
    // A DESKTOP width, always. The pane refuses to mount below `lg` — that is
    // what `useIsWideEnough` is for — so a stub that answered "no" for every
    // query would silently test the phone layout in every case here.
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
// The planets are WebGL: jsdom has no context, and this file is about WHICH pane
// the operator asked for, not about three.js. Each is stubbed to nothing, which
// keeps the pane's own element (and its `data-entry-visual`) in the DOM.
vi.mock("@/components/reactbits/originkit/Globe", () => ({ default: () => null }));
vi.mock("@/components/reactbits/originkit/GlobeMesh", () => ({ default: () => null }));
vi.mock("@/components/reactbits/originkit/DitherGlobe", () => ({ default: () => null }));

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
  vi.unstubAllGlobals();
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
  // The providers are there: this is the shipped composition.
  expect(text()).toContain(ru.auth.orContinueWith);
  // And so is the way to create an account, with registration open.
  expect(text()).toContain(ru.auth.createAccount);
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

it("draws no second pane unless the operator chose the desktop pair", async () => {
  // Classic is the shipped format: on a desktop a visitor still gets one card.
  mount();
  await settle();
  expect(
    container?.querySelector("[data-entry-visual]"),
    "a pane appeared on the classic screen",
  ).toBeNull();

  state.entry = { format: "split", visual: "globe" };
  mount();
  await settle();
  const pane = container?.querySelector("[data-entry-visual]");
  expect(pane, "the chosen visual is not on the screen").not.toBeNull();
  expect(pane?.getAttribute("data-entry-visual")).toBe("globe");
});

it("shows the operator's own media behind the copy, dimmed by their percentage", async () => {
  state.entry = {
    format: "split",
    visual: "media",
    mediaUrl: "https://cdn.example/entry.webp",
    mediaScrim: 60,
  };
  mount();
  await settle();

  const pane = container?.querySelector("[data-entry-visual='media']");
  expect(pane, "the media pane is gone").not.toBeNull();
  expect(pane?.querySelector("img")?.getAttribute("src")).toBe("https://cdn.example/entry.webp");
  const scrim = Array.from(pane?.querySelectorAll("div") ?? []).find(
    (node) => (node as HTMLElement).style.opacity === "0.6",
  );
  expect(scrim, "the media is not dimmed by the operator's setting").toBeDefined();
});

it("drops a media pane whose source is not something a browser may load", async () => {
  // The panel's DTO refuses these too; the cabinet re-states the rule because a
  // hand-edited column reaches it unchanged.
  state.entry = { format: "split", visual: "media", mediaUrl: "javascript:alert(1)" };
  mount();
  await settle();

  expect(container?.querySelector("[data-entry-visual='media'] img")).toBeNull();
});

it("plays a clip the panel uploaded itself, not only an https link", async () => {
  // «Загрузить файл» in the panel returns `/uploads/branding/<file>` and the
  // cabinet relays that path from its own origin — the pane used to accept only
  // `https:` here, so a successfully uploaded clip rendered an empty pane.
  state.entry = {
    format: "split",
    visual: "media",
    mediaUrl: "/uploads/branding/a1b2c3.mp4",
    mediaScrim: 0,
  };
  mount();
  await settle();

  const pane = container?.querySelector("[data-entry-visual='media']");
  expect(pane, "the media pane is gone").not.toBeNull();
  expect(pane?.querySelector("video")?.getAttribute("src")).toBe("/uploads/branding/a1b2c3.mp4");
});

const customEntry = {
  title: { ru: 'Мой кабинет', en: 'My account' },
  message: { ru: 'Способ входа', en: 'Sign in' },
  auth: { layout: 'providers-first', buttons: 'rows', order: ['TELEGRAM'], collapse: true },
};

it("applies operator order, keeps enabled providers and reveals the original form", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json([customEntry])));
  mount();
  await settle();
  expect(container?.querySelector("h1")?.textContent).toBe(customEntry.title.ru);
  const external = links().filter(link => link.href.includes("/auth/ext/"));
  expect(external.map(link => link.textContent)).toEqual([expect.stringContaining("Telegram"), expect.stringContaining("Google")]);
  const form = container?.querySelector<HTMLFormElement>("form");
  expect(form?.hidden).toBe(true);
  expect(links().some(link => link.href.includes("/register") && !link.closest("[hidden]"))).toBe(true);
  act(() => container?.querySelector<HTMLButtonElement>('button[aria-controls="entry-credentials"]')?.click());
  expect(form?.hidden).toBe(false);
  expect(container?.querySelector("form")).toBe(form);
});

it("does not collapse without providers or after interaction while the layout is loading", async () => {
  api.getExternalProviders.mockResolvedValueOnce([]);
  vi.stubGlobal("fetch", vi.fn(async () => Response.json([customEntry])));
  mount();
  await settle();
  expect(container?.querySelector("form")?.hidden).toBe(false);
  expect(container?.querySelector('[aria-controls="entry-credentials"]')).toBeNull();
});

it("keeps the form open if the user started typing before the response", async () => {
  let resolve!: (response: Response) => void;
  const request = new Promise<Response>(done => { resolve = done; });
  vi.stubGlobal("fetch", () => request);
  mount();
  act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "a" })); });
  resolve(Response.json([customEntry]));
  await settle();
  expect(container?.querySelector("form")?.hidden).toBe(false);
  expect(container?.querySelector("h1")?.textContent).toBe(ru.auth.signInTitle);
});
