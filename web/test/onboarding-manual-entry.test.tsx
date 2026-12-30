// @vitest-environment jsdom

/**
 * «ЗНАКОМСТВО» IS READ BY HAND — AND READING IT KILLS NOTHING.
 *
 * The four-step page at `/onboarding` used to be a first-run redirect, and it
 * marked `onboardingCompleted` on the way out. Both halves were wrong for the
 * same reason: that flag is the dashboard tour's own "have they seen it yet"
 * (`hooks/use-onboarding-tour`), so a customer sent through the page on their
 * first visit — the trial they had just activated — silently lost the tour it
 * was supposed to start.
 *
 * The owner's decision has two halves, and each is a case here:
 *
 *   * the way in is a Settings row, next to «Обучение заново», and it must not
 *     replay or reset the tour;
 *   * finishing or skipping the page must leave the flag alone, so the tour is
 *     still due when the customer reaches the dashboard.
 *
 * The other half of the decision — that the shell no longer redirects — is a
 * wiring fact about code this file cannot render without mocking the whole
 * shell; it is asserted in `test/web/onboarding-entry-points.test.ts`.
 */

import { motionDomProps } from "./motion-dom-props";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, type ComponentProps, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const navigation = vi.hoisted(() => ({ navigate: vi.fn() }));
const onboardingContext = vi.hoisted(() => ({ replayTour: vi.fn(), startTour: vi.fn() }));
const api = vi.hoisted(() => ({
  setOnboardingCompleted: vi.fn(async () => ({ success: true })),
}));
const routerState = vi.hoisted(() => ({
  params: new URLSearchParams(),
  setSearchParams: vi.fn(),
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "ru" } }),
}));
vi.mock("react-router", () => ({
  useNavigate: () => navigation.navigate,
  useSearchParams: () => [routerState.params, routerState.setSearchParams] as const,
  useLocation: () => ({ pathname: "/settings", search: "", hash: "", state: null, key: "k" }),
}));
vi.mock("motion/react", () => ({
  motion: new Proxy(
    {},
    {
      get:
        (_target, _tag: string) =>
        ({ children, ...props }: ComponentProps<"div">) => {
          const rest = motionDomProps(props);
          return <div {...(rest as ComponentProps<"div">)}>{children}</div>;
        },
    },
  ),
  AnimatePresence: ({ children }: { readonly children: ReactNode }) => <>{children}</>,
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/hooks/use-install-prompt", () => ({
  useInstallPrompt: () => ({
    canInstall: false,
    isStandalone: false,
    isIos: false,
    isTelegramWebview: false,
    promptInstall: vi.fn(async () => undefined),
  }),
  isStandalonePwa: () => false,
}));
vi.mock("@/hooks/use-session", () => ({
  SESSION_QUERY_KEY: ["session"],
  useSession: () => ({ session: { user: { id: "u-1" }, username: "u", onboardingCompleted: false } }),
}));
vi.mock("@/hooks/use-is-desktop", () => ({ useIsDesktop: () => false }));
vi.mock("@/lib/use-access-mode", () => ({
  useAccessMode: () => ({ known: true, restricted: false }),
}));
vi.mock("@/lib/api-client", () => ({
  getWheel: vi.fn(),
  getContestIndicators: vi.fn(),
  updateLanguage: vi.fn(),
  getNotifications: vi.fn(async () => ({ items: [], total: 0 })),
  getPaymentMethods: vi.fn(async () => ({ methods: [], total: 0, providerSubscriptions: [] })),
  setOnboardingCompleted: api.setOnboardingCompleted,
}));
vi.mock("@/i18n/i18n", () => ({ setLocale: vi.fn(), languageOptionsFor: () => [] }));
vi.mock("@/lib/branding-provider", () => ({
  useBranding: () => ({
    branding: { brandName: "Reiwa", iconColorMode: "default", iconColors: {} },
    locales: ["ru"],
    themeMode: "dark",
    canChooseThemeMode: false,
    setThemeMode: vi.fn(),
  }),
}));
vi.mock("@/features/onboarding/onboarding-tour-controller", () => ({
  useOnboardingContext: () => onboardingContext,
}));
vi.mock("@/features/auth/use-sign-out", () => ({
  useSignOut: () => ({ signOut: vi.fn(), isPending: false }),
}));
vi.mock("@/components/layout/sign-out-confirm-dialog", () => ({
  SignOutConfirmDialog: () => null,
}));
vi.mock("@/components/ui/flag-icon", () => ({ FlagIcon: () => null }));
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children }: { readonly children: ReactNode }) => <div>{children}</div>,
  DialogContent: ({ children }: { readonly children: ReactNode }) => <div>{children}</div>,
  DialogHeader: ({ children }: { readonly children: ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { readonly children: ReactNode }) => <h2>{children}</h2>,
  DialogDescription: ({ children }: { readonly children: ReactNode }) => <p>{children}</p>,
}));

import SettingsPage from "../src/features/settings/settings-page";
import OnboardingPage from "../src/features/onboarding/onboarding-page";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.clearAllMocks();
});

async function render(element: ReactNode): Promise<void> {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(<QueryClientProvider client={client}>{element}</QueryClientProvider>);
  });
  await act(async () => {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  });
}

function buttonSaying(text: string): HTMLButtonElement | undefined {
  return [...container.querySelectorAll<HTMLButtonElement>("button")].find((button) =>
    button.textContent?.includes(text),
  );
}

describe("the way into «Знакомство»", () => {
  it("is a Settings row that opens the page", async () => {
    await render(<SettingsPage />);

    const row = buttonSaying("settings.onboardingPage");
    expect(row, "no Settings row leads to /onboarding").toBeDefined();
    expect(container.textContent).toContain("settings.onboardingPageSub");

    await act(async () => row!.click());
    expect(navigation.navigate).toHaveBeenCalledWith("/onboarding");
  });

  it("sits next to «Обучение заново», which still replays the tour", async () => {
    // Two runs of the same tour, and the page is not one of them: reading the
    // introduction must not spend the replay.
    await render(<SettingsPage />);
    expect(buttonSaying("settings.replayTutorial"), "the replay row is gone").toBeDefined();

    await act(async () => buttonSaying("settings.onboardingPage")!.click());
    expect(onboardingContext.replayTour, "opening the page replayed the tour").not.toHaveBeenCalled();
  });

  it("does not mark the tour seen on the way in", async () => {
    await render(<SettingsPage />);
    await act(async () => buttonSaying("settings.onboardingPage")!.click());

    expect(api.setOnboardingCompleted).not.toHaveBeenCalled();
  });
});

describe("the page itself", () => {
  it("leaves the onboarding flag alone when it is skipped", async () => {
    // THE bug: this call is what silenced the first-run tour for every customer
    // sent through the page. It must not exist.
    await render(<OnboardingPage />);

    await act(async () => buttonSaying("intro.skip")!.click());

    expect(api.setOnboardingCompleted, "skipping the page marked the tour seen").not.toHaveBeenCalled();
    expect(navigation.navigate).toHaveBeenCalledWith("/dashboard", { replace: true });
  });

  it("leaves it alone when it is finished, too", async () => {
    await render(<OnboardingPage />);

    // Four steps: three «Далее», then «Начать» on the last one.
    for (let step = 0; step < 3; step += 1) {
      await act(async () => buttonSaying("intro.next")!.click());
    }
    await act(async () => buttonSaying("intro.start")!.click());

    expect(api.setOnboardingCompleted, "finishing the page marked the tour seen").not.toHaveBeenCalled();
    expect(navigation.navigate).toHaveBeenCalledWith("/dashboard", { replace: true });
  });
});
