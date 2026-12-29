// @vitest-environment jsdom

/**
 * The sign-in form's ONE field with the panel's e-mail switch on.
 *
 * The owner's rule: with `emailRegistration` on, a customer may sign in with
 * either their login or their e-mail — through the same input, because the
 * panel takes an address in the field it has always called `login`. So the
 * form only says so (label and placeholder become «Логин или e-mail»); what it
 * sends is unchanged, and both kind of identifier leave through the same field.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createHash } from "node:crypto";
import i18next from "i18next";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  locales: ["ru", "en"],
  login: vi.fn(),
  getPlatformPolicy: vi.fn(),
}));

// The page reads `matchMedia` at MODULE scope, so the stub has to exist before
// its import — and React reads the act flag before its first render.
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

vi.mock("@/lib/api-client", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...api,
}));

const route = vi.hoisted(() => ({
  navigate: vi.fn(),
  location: { pathname: "/sign-in", search: "", hash: "", state: null as unknown },
}));
vi.mock("react-router", () => ({
  useNavigate: () => route.navigate,
  useLocation: () => route.location,
  useSearchParams: () => [new URLSearchParams(route.location.search), vi.fn()],
  Link: ({ to, children }: { readonly to: string; readonly children?: ReactNode }) => (
    <a href={to}>{children}</a>
  ),
}));

// `motion.form` must stay a real form carrying its handlers: a mock that
// rendered only children swallowed `onSubmit`, and no submit ever ran.
vi.mock("motion/react", () => {
  const MOTION_ONLY = new Set([
    "initial",
    "animate",
    "exit",
    "transition",
    "variants",
    "whileHover",
    "whileTap",
    "whileFocus",
    "whileDrag",
    "whileInView",
    "viewport",
    "layout",
    "layoutId",
  ]);
  // Stable element types preserve the focused input across validation renders.
  return {
    motion: Object.fromEntries(["form", "div", "p", "span"].map(tag => [
      tag,
      ({ children, ...props }: { readonly children?: ReactNode } & Record<string, unknown>) =>
        createElement(tag, Object.fromEntries(Object.entries(props).filter(([name]) => !MOTION_ONLY.has(name))), children),
    ])),
  };
});
vi.mock("@/lib/branding-provider", () => ({
  useBranding: () => ({
    botUsername: "reiwa_bot",
    emailEnabled: false,
    locales: api.locales,
    // The CTA stencils the operator's brand name inside the pill; the watermark
    // layer must be present for the accessible-name case below.
    branding: { brandName: "Reiwa" },
  }),
}));
vi.mock("@/features/auth/external-auth-buttons", () => ({ ExternalAuthButtons: () => null }));
vi.mock("@/features/support/guest-support-link", () => ({ GuestSupportLink: () => null }));
vi.mock("@/components/ui/entry-background", () => ({ EntryBackground: () => null }));
vi.mock("@/components/ui/entry-brand-tile", () => ({ EntryBrandTile: () => null }));

import SignInPage from "../src/features/auth/sign-in-page";
import { en } from "../src/i18n/en";
import { ru } from "../src/i18n/ru";

const i18n = i18next.createInstance();
await i18n.use(initReactI18next).init({
  lng: "ru",
  fallbackLng: "ru",
  resources: { ru: { translation: ru }, en: { translation: en } },
  interpolation: { escapeValue: false },
});

const PASSWORD = "Correct-Horse-9";
const sha256 = (value: string): string => createHash("sha256").update(value, "utf8").digest("hex");

let root: Root | null = null;
let container: HTMLDivElement | null = null;

beforeAll(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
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
});

beforeEach(() => {
  window.history.replaceState({}, "", "/sign-in");
  api.login.mockResolvedValue({ success: true, redirectUrl: "/dashboard", requiresPasswordChange: false });
});

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function settle(): Promise<void> {
  for (let pass = 0; pass < 6; pass += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

function mount(): void {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <I18nextProvider i18n={i18n}>
          <SignInPage />
        </I18nextProvider>
      </QueryClientProvider>,
    );
  });
}

function field(selector: string): HTMLInputElement | null {
  return container?.querySelector<HTMLInputElement>(selector) ?? null;
}

async function typeInto(element: HTMLInputElement | null, value: string): Promise<void> {
  if (!element) throw new Error("no such field");
  await act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function submit(): Promise<void> {
  const form = container?.querySelector("form");
  if (!(form instanceof HTMLFormElement)) throw new Error("no form");
  // `requestSubmit` is a jsdom hole ("Not implemented"); the submit event it
  // would fire is what React listens for.
  await act(async () => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  await settle();
}

it("focuses missing fields without attempting authentication and keeps input when switching languages", async () => {
  api.getPlatformPolicy.mockResolvedValue({ accessMode: "PUBLIC", emailRegistration: true });
  mount();
  await settle();
  const login = field("#signin-username");
  const password = field("#signin-password");
  await submit();
  expect(document.activeElement).toBe(login);
  expect(container?.textContent).toContain(ru.auth.identifierMissing);
  expect(container?.textContent).not.toContain(ru.auth.invalidCredentials);
  await typeInto(login, "reader@example.org");
  await submit();
  expect(document.activeElement).toBe(password);
  expect(login?.hasAttribute("aria-invalid")).toBe(false);
  expect(password?.getAttribute("aria-invalid")).toBe("true");
  try {
    await act(async () => container?.querySelector<HTMLButtonElement>('button[lang="en"]')?.click());
    expect(container?.textContent).toContain(en.auth.passwordMissing);
    expect(login?.value).toBe("reader@example.org");
    expect(api.login).not.toHaveBeenCalled();
  } finally {
    await act(async () => { await i18n.changeLanguage("ru"); });
    localStorage.removeItem("reiwa_locale");
  }
});

it("respects a single language set by the operator", async () => {
  api.locales = ["ru"];
  try {
    mount();
    await settle();
    expect(container?.querySelector('button[lang]')).toBeNull();
  } finally { api.locales = ["ru", "en"]; }
});

describe("the sign-in form with the panel's e-mail switch", () => {
  it("names the one field «Логин или e-mail» and sends either identifier through it", async () => {
    api.getPlatformPolicy.mockResolvedValue({ accessMode: "PUBLIC", emailRegistration: true });
    mount();
    await settle();

    const identifier = field("input[name='username']");
    expect(identifier, "the single identifier field is gone").not.toBeNull();
    const label = container?.querySelector("label[for='signin-username']")?.textContent ?? "";
    expect(label).toBe(ru.auth.usernameOrEmail);
    expect(identifier?.getAttribute("placeholder")).toBe(ru.auth.usernameOrEmailPlaceholder);

    // A login... The password goes in the CLEAR with its digest beside it: the
    // panel verifies the text and re-saves the row, and the digest keeps an
    // account that has not been through that path yet signing in.
    await typeInto(identifier, "alice");
    await typeInto(field("input[name='password']"), PASSWORD);
    await submit();
    expect(api.login.mock.calls[0]?.[0]).toEqual({
      username: "alice",
      password: PASSWORD,
      passwordHash: sha256(PASSWORD),
    });

    // ...and an address, through the same field.
    await typeInto(field("input[name='username']"), "alice@example.com");
    await typeInto(field("input[name='password']"), PASSWORD);
    await submit();
    expect(api.login.mock.calls[1]?.[0]).toEqual({
      username: "alice@example.com",
      password: PASSWORD,
      passwordHash: sha256(PASSWORD),
    });
    expect(api.login).toHaveBeenCalledTimes(2);
  });

  it("keeps the plain «Имя пользователя» wording when the switch is off or the field is absent", async () => {
    api.getPlatformPolicy.mockResolvedValue({ accessMode: "PUBLIC" });
    mount();
    await settle();

    const label = container?.querySelector("label[for='signin-username']")?.textContent ?? "";
    expect(label).toBe(ru.auth.username);
    expect(field("input[name='username']")?.getAttribute("placeholder")).toBe(
      ru.auth.usernamePlaceholder,
    );
  });
});
