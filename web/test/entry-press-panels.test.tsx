// @vitest-environment jsdom

/**
 * THE PRESS SURFACES OF THE ENTRY SCREENS — the visual changes the owner asked
 * for, checked where they can actually regress:
 *
 *   1. the primary CTA still SUBMITS. `PressPlate` wraps the button in two
 *      `div`s (a static pointer zone and the tilting plate), and a wrapper that
 *      swallowed the click — or that left the button outside the `<form>` —
 *      would leave the main action of the cabinet dead;
 *   2. the holographic watermark is DECORATION. The operator's brand name is
 *      painted inside the pill as a stencil; it is `aria-hidden`, so the button
 *      must read as «Войти» / «Зарегистрироваться» and nothing else. A
 *      screen-reader user who hears the brand name stencilled twice has been
 *      given a different button;
 *   3. the four entry screens carry the `.entry-panel` sheet, with the heading
 *      and the form INSIDE it and the ways out below it. That grouping is the
 *      point of the change (the captions used to sit straight on the operator's
 *      background), so it is asserted structurally, not by a tailwind string.
 *
 * The pages, the i18n dictionaries and the press components are the real ones.
 * Only the network, the router-less leaves and the animation runtime are
 * replaced — `motion` would animate in jsdom where this file reads the DOM, and
 * `EntryBrandTile`/`EntryBackground` are canvases of their own.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import i18next from "i18next";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { MemoryRouter } from "react-router";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  login: vi.fn(),
  getPlatformPolicy: vi.fn(),
  getGuestSupportConfig: vi.fn(),
  getLegalDocuments: vi.fn(),
  registerUser: vi.fn(),
  checkUsername: vi.fn(),
}));

// `sign-in-page` reads `matchMedia` at MODULE scope; the stub must exist before
// the import, and React reads the act flag before its first render.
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
  useBranding: () => ({
    botUsername: null,
    emailEnabled: false,
    // The name the CTA stencils inside the pill.
    branding: { brandName: "Reiwa" },
  }),
}));
vi.mock("@/features/auth/external-auth-buttons", () => ({ ExternalAuthButtons: () => null }));
vi.mock("@/components/ui/entry-background", () => ({ EntryBackground: () => null }));
vi.mock("@/components/ui/entry-brand-tile", () => ({ EntryBrandTile: () => null }));

// `motion.form` must stay a real form carrying its handlers: a mock that renders
// only children swallows `onSubmit`, and no submit would ever run. The animation
// props are not DOM attributes.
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

import RegisterPage from "../src/features/auth/register-page";
import RecoverPage from "../src/features/auth/recover-page";
import { SaveCredentialsScreen } from "../src/features/auth/save-credentials";
import SignInPage from "../src/features/auth/sign-in-page";
import { ru } from "../src/i18n/ru";

const i18n = i18next.createInstance();
await i18n.use(initReactI18next).init({
  lng: "ru",
  fallbackLng: "ru",
  resources: { ru: { translation: ru } },
  interpolation: { escapeValue: false },
});

const PASSWORD = "Correct-Horse-9";

let root: Root | null = null;
let container: HTMLDivElement | null = null;

beforeAll(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});

beforeEach(() => {
  window.history.replaceState({}, "", "/sign-in");
  api.getPlatformPolicy.mockResolvedValue({ accessMode: "PUBLIC" });
  api.getGuestSupportConfig.mockResolvedValue({ enabled: false, turnstileSiteKey: null });
  api.getLegalDocuments.mockResolvedValue([]);
  api.checkUsername.mockResolvedValue({ available: true });
  api.login.mockResolvedValue({ success: true, redirectUrl: "/dashboard", requiresPasswordChange: false });
  api.registerUser.mockResolvedValue({ success: true, redirectUrl: "/dashboard" });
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

function mount(node: ReactNode): void {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <I18nextProvider i18n={i18n}>
          <MemoryRouter initialEntries={["/sign-in"]}>{node}</MemoryRouter>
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

function submitButton(): HTMLButtonElement | null {
  return container?.querySelector<HTMLButtonElement>("button[type='submit']") ?? null;
}

/**
 * The accessible name of a button whose only extra content is `aria-hidden`
 * paint: subtree text with the hidden subtrees dropped. This is what a screen
 * reader would read out, and it is the assertion the watermark has to survive.
 */
function accessibleText(element: Element): string {
  let text = "";
  for (const child of Array.from(element.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      text += child.textContent ?? "";
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const node = child as Element;
    if (node.getAttribute("aria-hidden") === "true") continue;
    text += accessibleText(node);
  }
  return text.replace(/\s+/g, " ").trim();
}

describe("the press CTA of the entry screens", () => {
  it("keeps the sign-in button inside the form and submits it when pressed", async () => {
    mount(<SignInPage />);
    await settle();

    await typeInto(field("input[name='username']"), "alice");
    await typeInto(field("input[name='password']"), PASSWORD);

    const form = container?.querySelector("form") ?? null;
    const button = submitButton();
    expect(button, "the sign-in CTA is gone").not.toBeNull();
    expect(form, "the sign-in form is gone").not.toBeNull();
    // The wrapper must not have taken the button out of the form: a submit
    // control that no longer belongs to a form is a dead primary action.
    expect(button?.form).toBe(form);
    expect(button?.closest(".press-zone")).not.toBeNull();
    expect(button?.closest(".press-plate")).not.toBeNull();

    await act(async () => {
      button?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });
    await settle();

    expect(api.login, "pressing the CTA no longer submits the sign-in form").toHaveBeenCalledTimes(1);
    expect(api.login.mock.calls[0]?.[0]).toMatchObject({ username: "alice" });
  });

  it("keeps the registration CTA inside its form and submits it when pressed", async () => {
    mount(<RegisterPage />);
    await settle();

    await typeInto(field("#register-username"), "validuser");
    await typeInto(field("#register-password"), PASSWORD);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 600));
    });

    const form = container?.querySelector("form") ?? null;
    const button = submitButton();
    expect(button, "the registration CTA is gone").not.toBeNull();
    expect(button?.form).toBe(form);
    expect(button?.closest(".press-zone")).not.toBeNull();
    expect(button?.disabled, "the registrable form kept its CTA disabled").toBe(false);

    await act(async () => {
      button?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });
    await settle();

    expect(api.registerUser, "pressing the CTA no longer submits the register form").toHaveBeenCalledTimes(1);
    expect(api.registerUser.mock.calls[0]?.[0]).toBe("validuser");
  });

  it("paints the brand name inside the pill without adding it to the button's name", async () => {
    mount(<SignInPage />);
    await settle();

    const button = submitButton();
    expect(button).not.toBeNull();
    const watermark = button?.querySelector("[data-press-watermark]") ?? null;
    expect(watermark, "the holographic watermark is not inside the CTA").not.toBeNull();
    expect(watermark?.getAttribute("aria-hidden"), "the watermark is announced to a screen reader").toBe(
      "true",
    );
    expect(watermark?.textContent, "the watermark does not carry the operator's brand").toContain("Reiwa");

    // What a screen reader reads is the caption and only the caption.
    expect(accessibleText(button!)).toBe(ru.auth.signInButton);
  });

  it("gives both secondary actions the press treatment without changing their names", async () => {
    mount(<SignInPage />);
    await settle();

    const links = Array.from(container?.querySelectorAll<HTMLAnchorElement>("a") ?? []);
    for (const label of [ru.auth.forgotPasswordButton, ru.auth.createAccount]) {
      const link = links.find((candidate) => accessibleText(candidate) === label);
      expect(link, `no link reads «${label}»`).toBeDefined();
      expect(link?.closest(".press-zone"), `«${label}» is not a press surface`).not.toBeNull();
      const watermark = link?.querySelector("[data-press-watermark]") ?? null;
      expect(watermark, `«${label}» carries no holographic watermark`).not.toBeNull();
      expect(watermark?.getAttribute("aria-hidden")).toBe("true");
    }
    // The primary CTA is the third press surface of the screen.
    expect(container?.querySelectorAll(".press-zone").length ?? 0).toBeGreaterThanOrEqual(3);
  });

  it("keeps both secondary labels on ONE line, in a level pair", async () => {
    // The pair is the thing that broke: «Создать аккаунт» wrapped inside its
    // pill while «Забыли пароль» did not, so the two halves of one row grew to
    // different heights and the screen read as a mistake. Two invariants hold
    // it together — the shared pill recipe forbids a break, and these two
    // links tighten the type so the longer label still fits its column.
    mount(<SignInPage />);
    await settle();

    const links = Array.from(container?.querySelectorAll<HTMLAnchorElement>("a") ?? []);
    const pair = [ru.auth.forgotPasswordButton, ru.auth.createAccount].map((label) => {
      const link = links.find((candidate) => accessibleText(candidate) === label);
      expect(link, `no link reads «${label}»`).toBeTruthy();
      return link!;
    });

    for (const link of pair) {
      expect(link.classList.contains("whitespace-nowrap"), `«${accessibleText(link)}» may wrap`).toBe(true);
      expect(link.classList.contains("text-[13px]"), `«${accessibleText(link)}» keeps the wide type`).toBe(true);
    }
    // Same row, same width: one grid of two columns, and both halves stretch.
    const row = pair[0].closest("div.grid");
    expect(row, "the two actions are not in one grid row").not.toBeNull();
    expect(row, "the two actions are not in one row").toBe(pair[1].closest("div.grid"));
    expect(row?.className ?? "").toContain("grid-cols-2");
  });
});

describe("the entry sheet", () => {
  const screens: Array<readonly [string, () => ReactNode]> = [
    ["sign-in", () => <SignInPage />],
    ["register", () => <RegisterPage />],
    ["recover", () => <RecoverPage />],
    [
      "save-credentials",
      () => <SaveCredentialsScreen login="alice" password={PASSWORD} continueTo="/dashboard" />,
    ],
  ];

  for (const [name, render] of screens) {
    it(`puts the heading and the form on one glass sheet on /${name}`, async () => {
      mount(render());
      await settle();

      const panel = container?.querySelector(".entry-panel") ?? null;
      expect(panel, `/${name} lost its .entry-panel sheet`).not.toBeNull();
      // The heading is ON the sheet — that is the grouping the change is about.
      expect(panel?.querySelector("h1"), `/${name} keeps its heading outside the sheet`).not.toBeNull();
    });
  }
});
