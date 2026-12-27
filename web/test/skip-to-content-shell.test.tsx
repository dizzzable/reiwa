// @vitest-environment jsdom

/**
 * «ПЕРЕЙТИ К СОДЕРЖИМОМУ» IN THE CABINET SHELL.
 *
 * A keyboard user used to Tab through the whole navigation — the sidebar on a
 * desktop, the floating capsule on a phone — before reaching anything on the
 * page, on every route. The skip link is the first Tab stop of the shell and
 * hands focus to `<main>`.
 *
 * What is held here, on both layouts:
 *   1. the skip link is the FIRST focusable element the shell renders, ahead of
 *      the navigation it exists to skip;
 *   2. it points at the one `<main>` landmark, which can take focus;
 *   3. activating it moves focus there and leaves the URL fragment alone (in
 *      the Mini App the fragment carries Telegram's launch data).
 *
 * The mocks are the ones `page-backdrop-covers-content.test.tsx` renders the
 * shell with; the sidebar is a real `<nav>` with a link in it, so "ahead of the
 * navigation" is checked against something that can take focus.
 */

import { act, type ReactNode, type SVGProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Branding } from "../src/types/branding";

vi.hoisted(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const brandingState = vi.hoisted(() => ({ branding: {} as Partial<Branding> }));
const viewport = vi.hoisted(() => ({ isDesktop: true }));

const Icon = (_props: SVGProps<SVGSVGElement>) => <svg />;

vi.mock("@/lib/api-client", () => ({
  reportSurface: vi.fn(),
  getPlatformPolicy: vi.fn(),
}));
vi.mock("@/lib/push", () => ({ ensurePushSubscription: vi.fn(async () => false) }));
vi.mock("@/hooks/use-session", () => ({
  SESSION_QUERY_KEY: ["session"],
  useSession: () => ({
    session: { userId: "u1", telegramId: "42", webAccount: { login: "u1" } },
    isLoading: false,
    isAuthenticated: true,
  }),
}));
vi.mock("@/hooks/use-user-realtime", () => ({ useUserRealtime: () => undefined }));
vi.mock("@/hooks/use-is-desktop", () => ({ useIsDesktop: () => viewport.isDesktop }));
vi.mock("@/hooks/use-install-prompt", () => ({ isStandalonePwa: () => false }));
vi.mock("@/lib/branding-provider", () => ({
  useBranding: () => ({ branding: brandingState.branding }),
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({ data: { requireTelegramWebCredentials: false } }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
vi.mock("react-router", () => ({
  Navigate: ({ to }: { readonly to: string }) => <span data-redirect={to} />,
  NavLink: ({
    to,
    children,
    ...rest
  }: { readonly to: string; readonly children?: ReactNode } & Record<string, unknown>) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
  Outlet: () => <button type="button" data-testid="route-content">route</button>,
  useLocation: () => ({ pathname: "/dashboard", search: "" }),
  useNavigate: () => vi.fn(),
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("motion/react", () => ({
  domMax: {},
  LazyMotion: ({ children }: { readonly children?: ReactNode }) => <>{children}</>,
  m: {
    span: ({ layoutId: _layoutId, transition: _transition, ...props }: Record<string, unknown>) => (
      <span {...props} />
    ),
  },
}));
vi.mock("@/components/layout/use-nav-tabs", () => ({
  useNavTabs: () => [
    { to: "/dashboard", icon: Icon, label: "Подписки", testId: "tab-dashboard", matchPrefix: ["/dashboard"] },
  ],
  resolveActiveTabTo: () => "/dashboard",
}));
vi.mock("@/components/layout/side-nav", () => ({
  SideNav: () => (
    <nav data-testid="side-nav">
      <a href="/dashboard">Подписки</a>
    </nav>
  ),
}));
vi.mock("@/components/layout/route-content-boundary", () => ({
  RouteContentBoundary: ({ children }: { readonly children?: ReactNode }) => children,
}));
vi.mock("@/features/onboarding/onboarding-tour-controller", () => ({
  OnboardingTourProvider: ({ children }: { readonly children?: ReactNode }) => children,
  useOnboardingContext: () => ({
    startTour: () => undefined,
    replayTour: () => undefined,
    startDemo: () => undefined,
    isActive: false,
    autoStartPending: false,
  }),
}));
vi.mock("@/components/ui/network-bg", () => ({ NetworkBg: () => <div data-testid="network-bg" /> }));
vi.mock("@/components/layout/app-background", () => ({ AppBackground: () => null }));

import StealthLayout from "@/components/layout/stealth-layout";
import { MAIN_CONTENT_ID } from "@/components/layout/skip-to-content-link";
import { usePageBackdropStore } from "@/stores/page-backdrop.store";
import { DEFAULT_BRANDING } from "@/types/branding";

/** What the browser puts in the Tab order, in document order. */
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function mount(): HTMLDivElement {
  brandingState.branding = { ...DEFAULT_BRANDING };
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root?.render(<StealthLayout />));
  return container;
}

beforeEach(() => {
  usePageBackdropStore.setState({ backdrop: null });
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

describe.each([
  { layout: "desktop", isDesktop: true, nav: "[data-testid='side-nav']" },
  { layout: "phone", isDesktop: false, nav: "[data-tour='bottom-nav']" },
])("the $layout shell", ({ isDesktop, nav }) => {
  beforeEach(() => {
    viewport.isDesktop = isDesktop;
  });

  it("puts the skip link first in the Tab order, ahead of the navigation", () => {
    const host = mount();
    const focusable = Array.from(host.querySelectorAll<HTMLElement>(FOCUSABLE));
    expect(focusable.length, "the shell rendered nothing focusable").toBeGreaterThan(1);
    const first = focusable[0];
    expect(first.hasAttribute("data-skip-link"), "the first Tab stop is not the skip link").toBe(true);
    expect(first.textContent).toBe("common.skipToContent");

    const navigation = host.querySelector(nav);
    expect(navigation, "the navigation did not render").not.toBeNull();
    expect(
      first.compareDocumentPosition(navigation!) & Node.DOCUMENT_POSITION_FOLLOWING,
      "the navigation comes before the skip link",
    ).toBeTruthy();
  });

  it("is hidden until focused", () => {
    const link = mount().querySelector<HTMLElement>("[data-skip-link]");
    expect(link?.className).toMatch(/(^|\s)sr-only(\s|$)/);
    expect(link?.className).toContain("focus:not-sr-only");
  });

  it("points at the one <main>, and that landmark can take focus", () => {
    const host = mount();
    const mains = host.querySelectorAll("main");
    expect(mains).toHaveLength(1);
    expect(mains[0].id).toBe(MAIN_CONTENT_ID);
    expect(mains[0].getAttribute("tabindex")).toBe("-1");
    expect(host.querySelector("[data-skip-link]")?.getAttribute("href")).toBe(`#${MAIN_CONTENT_ID}`);
  });

  it("moves focus into <main> and leaves the URL fragment alone", () => {
    const host = mount();
    const before = window.location.hash;
    const link = host.querySelector<HTMLAnchorElement>("[data-skip-link]")!;
    const click = new MouseEvent("click", { bubbles: true, cancelable: true });
    act(() => {
      link.dispatchEvent(click);
    });
    expect(click.defaultPrevented, "the browser was left to rewrite the fragment").toBe(true);
    expect(window.location.hash).toBe(before);
    expect(document.activeElement).toBe(host.querySelector("main"));
  });
});

it("keeps the active route and its in-flight animation when a tablet crosses the sidebar breakpoint", () => {
  viewport.isDesktop = false;
  const host = mount();
  const content = host.querySelector('[data-testid="route-content"]');
  const scroller = host.querySelector("main");
  expect(content).not.toBeNull();
  for (const wide of [true, false]) {
    viewport.isDesktop = wide;
    act(() => root?.render(<StealthLayout />));
    expect(Boolean(host.querySelector('[data-testid="side-nav"]'))).toBe(wide);
    expect(host.querySelector('[data-testid="route-content"]')).toBe(content);
    expect(host.querySelector("main")).toBe(scroller);
  }
});
