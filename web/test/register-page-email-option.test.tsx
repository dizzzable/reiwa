// @vitest-environment jsdom

/**
 * Registration with the panel's `emailRegistration` switch on.
 *
 * The form asks for THREE fields then — e-mail, login, password — and sends all
 * three: the login is still the account's name and is still probed for
 * availability, the address is a second way in. With the switch off, or on a
 * panel that never sends the field, the form keeps the two fields it always
 * had and no address is sent.
 *
 * The page, its real `useAccessMode` and its query options are what is driven;
 * only the network functions, the router and the unrelated leaves are replaced.
 * The translations are the real Russian ones, so a missing key fails here as a
 * key instead of passing as words.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import i18next from "i18next";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  getPlatformPolicy: vi.fn(),
  getLegalDocuments: vi.fn(),
  getGuestSupportConfig: vi.fn(),
  registerUser: vi.fn(),
  checkUsername: vi.fn(),
  login: vi.fn(),
}));

// Read by React when it decides whether `act` is allowed; set before any
// import of the page.
vi.hoisted(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

vi.mock("@/lib/api-client", () => api);
vi.mock("react-router", () => ({
  useLocation: () => ({ state: null }),
  Link: ({ children }: { readonly children?: ReactNode }) => <a>{children}</a>,
  useNavigate: () => vi.fn(),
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
  return {
    motion: new Proxy(
      {},
      {
        get: (_target, tag: string) =>
          ({ children, ...props }: { readonly children?: ReactNode } & Record<string, unknown>) =>
            createElement(
              tag,
              Object.fromEntries(Object.entries(props).filter(([name]) => !MOTION_ONLY.has(name))),
              children,
            ),
      },
    ),
  };
});
vi.mock("@/components/ui/network-bg", () => ({ NetworkBg: () => null }));
vi.mock("@/features/auth/external-auth-buttons", () => ({ ExternalAuthButtons: () => null }));
// The save-your-credentials screen mounts after a successful registration; the
// session and branding it reads are not this file's subject.
vi.mock("@/hooks/use-session", () => ({
  useSession: () => ({ session: null, isLoading: false, isAuthenticated: false }),
  SESSION_QUERY_KEY: ["session"],
}));
vi.mock("@/lib/branding-provider", () => ({
  useBranding: () => ({ emailEnabled: false, botUsername: null, branding: { brandName: "Reiwa" } }),
}));

import RegisterPage from "../src/features/auth/register-page";
import { ru } from "../src/i18n/ru";

const i18n = i18next.createInstance();
await i18n.use(initReactI18next).init({
  lng: "ru",
  fallbackLng: "ru",
  resources: { ru: { translation: ru } },
  interpolation: { escapeValue: false },
});

const EMAIL = "user@example.com";
const LOGIN = "validuser";
const PASSWORD = "Correct-Horse-9";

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
  window.history.replaceState({}, "", "/register");
  api.getLegalDocuments.mockResolvedValue([]);
  api.getGuestSupportConfig.mockResolvedValue({ enabled: false, turnstileSiteKey: null });
  api.checkUsername.mockResolvedValue({ available: true });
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
          <RegisterPage />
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

describe("the register form with the panel's e-mail switch", () => {
  it("ignores an unavailable response for a username the user already replaced", async () => {
    api.getPlatformPolicy.mockResolvedValue({ accessMode: "PUBLIC", emailRegistration: true });
    let resolveFirst!: (result: { available: boolean }) => void;
    api.checkUsername.mockReturnValueOnce(new Promise(resolve => { resolveFirst = resolve; }));
    mount();
    await settle();
    vi.useFakeTimers();
    try {
      await typeInto(field("#register-username"), LOGIN);
      await act(async () => { await vi.advanceTimersByTimeAsync(500); });
      await typeInto(field("#register-username"), "secondlogin");
      await act(async () => { await vi.advanceTimersByTimeAsync(500); });
      expect(api.checkUsername.mock.calls.map(([login]) => login)).toEqual([LOGIN, "secondlogin"]);
      await act(async () => { resolveFirst({ available: false }); });
      expect(container?.textContent).not.toContain(i18n.t("register.errorUsernameTaken"));
      expect(field("#register-username")?.value).toBe("secondlogin");
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows Email, Login and Password, and sends all three", async () => {
    api.getPlatformPolicy.mockResolvedValue({ accessMode: "PUBLIC", emailRegistration: true });
    api.registerUser.mockResolvedValue({ success: true, redirectUrl: "/dashboard" });
    api.login.mockResolvedValue({ success: true, redirectUrl: "/dashboard", requiresPasswordChange: false });
    mount();
    await settle();

    const email = field("#register-email");
    expect(email, "the e-mail field is missing with the switch on").not.toBeNull();
    expect(email?.getAttribute("type")).toBe("email");
    expect(email?.getAttribute("autocomplete")).toBe("email");
    expect(email?.getAttribute("inputmode")).toBe("email");
    expect(field("#register-username"), "the chosen login is still asked for").not.toBeNull();
    expect(field("#register-password")).not.toBeNull();

    await typeInto(email, EMAIL);
    await typeInto(field("#register-username"), LOGIN);
    await typeInto(field("#register-password"), PASSWORD);
    // The login keeps its availability probe: it is still a chosen identifier.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 600));
    });
    expect(api.checkUsername).toHaveBeenCalledWith(LOGIN);

    await submit();

    expect(api.registerUser).toHaveBeenCalledTimes(1);
    const call = api.registerUser.mock.calls[0] as unknown[];
    expect(call?.[0], "the chosen login is what the account is named by").toBe(LOGIN);
    expect(call?.[1]).toMatch(/^[a-f0-9]{64}$/);
    expect(call?.[6], "the address did not reach the registration").toBe(EMAIL);
  });

  it("refuses an address that is not one, in words from the dictionary", async () => {
    api.getPlatformPolicy.mockResolvedValue({ accessMode: "PUBLIC", emailRegistration: true });
    mount();
    await settle();

    await typeInto(field("#register-email"), "user@");
    await typeInto(field("#register-username"), LOGIN);
    await typeInto(field("#register-password"), PASSWORD);
    await submit();

    expect(api.registerUser, "an address the panel could only refuse was sent").not.toHaveBeenCalled();
    const shown = container?.querySelector("#email-error")?.textContent ?? "";
    expect(shown).toBe(ru.register.emailError.invalid);
    expect(shown).not.toBe("register.emailError.invalid");
  });

  it("shows only Login and Password when the switch is off", async () => {
    api.getPlatformPolicy.mockResolvedValue({ accessMode: "PUBLIC" });
    api.registerUser.mockResolvedValue({ success: true, redirectUrl: "/dashboard" });
    api.login.mockResolvedValue({ success: true, redirectUrl: "/dashboard", requiresPasswordChange: false });
    mount();
    await settle();

    expect(field("#register-email"), "an address is asked for on a panel that cannot register one").toBeNull();
    expect(field("#register-username")).not.toBeNull();
    expect(field("#register-password")).not.toBeNull();

    await typeInto(field("#register-username"), LOGIN);
    await typeInto(field("#register-password"), PASSWORD);
    await submit();

    expect(api.registerUser).toHaveBeenCalledTimes(1);
    const call = api.registerUser.mock.calls[0] as unknown[];
    expect(call?.[0]).toBe(LOGIN);
    expect(call?.[6], "an address was sent although the field was never shown").toBeUndefined();
  });

  it("shows only Login and Password when the policy says the switch is off", async () => {
    api.getPlatformPolicy.mockResolvedValue({ accessMode: "PUBLIC", emailRegistration: false });
    mount();
    await settle();

    expect(field("#register-email")).toBeNull();
    expect(field("#register-username")).not.toBeNull();
  });
});
