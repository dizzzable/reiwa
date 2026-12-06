// @vitest-environment jsdom
/**
 * `/tariffs` — the catalogue for a guest, behind the operator's «Показывать
 * тарифы гостям» (D4).
 *
 *  - off (the default): no catalogue is fetched and the visitor goes to sign-in;
 *  - on: the anonymous catalogue's cards, free trials left out, each card's
 *    press going to sign-up — or sign-in when nobody may register — with
 *    `?next=/plans?plan=<id>`;
 *  - signed in: to `/plans`, where the subscriber's own prices are;
 *  - «Тарифы» on the entry screens only when on;
 *  - `/plans?plan=<id>` after sign-in opens that plan's purchase.
 */
import { notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import i18next, { type TFunction } from "i18next";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ getPlans: vi.fn() }));
const state = vi.hoisted(() => ({
  entry: { showTariffs: true, showCreateAccount: true } as Record<string, unknown>,
  brandingLoading: false,
  session: null as unknown,
  sessionLoading: false,
  registrationBlocked: false,
}));
const navigate = vi.hoisted(() => vi.fn());
const translate = vi.hoisted(() => ({
  t: ((key: string) => key) as (key: string, options?: Record<string, unknown>) => string,
}));

vi.mock("@/lib/api-client", () => api);
vi.mock("react-router", () => ({
  useNavigate: () => navigate,
  Navigate: ({ to }: { readonly to: string }) => <div data-testid="redirect" data-to={to} />,
  Link: ({ to, children, ...rest }: { readonly to: string; readonly children?: ReactNode }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string, options?: Record<string, unknown>) => translate.t(key, options) }),
}));
vi.mock("@/lib/branding-provider", () => ({
  useBranding: () => ({
    entry: { ...DEFAULTS(), ...state.entry },
    isLoading: state.brandingLoading,
    customIcons: [],
  }),
}));
vi.mock("@/hooks/use-session", () => ({
  useSession: () => ({ session: state.session, isLoading: state.sessionLoading }),
}));
vi.mock("@/lib/use-access-mode", () => ({
  useAccessMode: () => ({ registrationBlocked: state.registrationBlocked }),
}));
// The card itself is `/plans`'s and has its own tests: here it is a button that names its plan.
vi.mock("@/features/plans/tariff-card", () => ({
  TariffCard: ({ plan, onClick }: { readonly plan: { id: string; name: string }; readonly onClick: () => void }) => (
    <button type="button" data-testid="tariff-card" data-plan={plan.id} onClick={onClick}>
      {plan.name}
    </button>
  ),
}));

import { DEFAULT_ENTRY_SETTINGS, resolveEntrySettings } from "../src/lib/entry-settings";
function DEFAULTS() {
  return DEFAULT_ENTRY_SETTINGS as unknown as Record<string, unknown>;
}

import PublicTariffsPage from "../src/features/plans/public-tariffs-page";
import { GuestTariffsLink } from "../src/features/plans/guest-tariffs-link";
import { guestPlanDestination, readGuestPlanId } from "../src/features/plans/guest-plan-destination";
import { ru } from "../src/i18n/ru";
import { en } from "../src/i18n/en";

let ruT: TFunction;
let root: Root | null = null;
let container: HTMLDivElement | null = null;
let queryClient: QueryClient;

beforeAll(async () => {
  const instance = i18next.createInstance();
  await instance.init({ lng: "ru", resources: { ru: { translation: ru } }, interpolation: { escapeValue: false } });
  ruT = instance.t.bind(instance);
});

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  });
}

async function mount(node: ReactNode): Promise<void> {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root?.render(<QueryClientProvider client={queryClient}>{node}</QueryClientProvider>);
  });
  await settle();
  await settle();
}

function redirect(): string | null {
  return container?.querySelector('[data-testid="redirect"]')?.getAttribute("data-to") ?? null;
}

const PLANS = [
  { id: "plan-a", name: "Стандарт", isTrial: false, trialFree: false, durations: [] },
  { id: "plan-trial", name: "Пробный", isTrial: true, trialFree: true, durations: [] },
  { id: "plan-paid-trial", name: "Платный пробный", isTrial: true, trialFree: false, durations: [] },
];

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  notifyManager.setScheduler(queueMicrotask);
  translate.t = (key, options) => ruT(key, options);
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  state.entry = { showTariffs: true, showCreateAccount: true };
  state.brandingLoading = false;
  state.session = null;
  state.sessionLoading = false;
  state.registrationBlocked = false;
  api.getPlans.mockResolvedValue(PLANS);
});

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("the operator's switch", () => {
  it("is off by default and on only for a real true", () => {
    expect(DEFAULT_ENTRY_SETTINGS.showTariffs).toBe(false);
    expect(resolveEntrySettings({}).showTariffs).toBe(false);
    expect(resolveEntrySettings({ showTariffs: "yes" }).showTariffs).toBe(false);
    expect(resolveEntrySettings({ showTariffs: true }).showTariffs).toBe(true);
  });
});

describe("/tariffs", () => {
  it("off: sends the visitor to sign in and fetches no catalogue", async () => {
    state.entry = { showTariffs: false };
    await mount(<PublicTariffsPage />);
    expect(redirect()).toBe("/sign-in");
    expect(api.getPlans).not.toHaveBeenCalled();
  });

  it("waits for the operator's config before deciding", async () => {
    state.entry = { showTariffs: false };
    state.brandingLoading = true;
    await mount(<PublicTariffsPage />);
    expect(redirect()).toBeNull();
    expect(api.getPlans).not.toHaveBeenCalled();
  });

  it("signed in: to /plans, where their own prices are", async () => {
    state.session = { userId: "u1" };
    await mount(<PublicTariffsPage />);
    expect(redirect()).toBe("/plans");
    expect(api.getPlans).not.toHaveBeenCalled();
  });

  it("on: the anonymous catalogue's cards, free trials left out", async () => {
    await mount(<PublicTariffsPage />);
    expect(redirect()).toBeNull();
    expect(api.getPlans).toHaveBeenCalledTimes(1);
    const cards = [...(container?.querySelectorAll('[data-testid="tariff-card"]') ?? [])].map((card) =>
      card.getAttribute("data-plan"),
    );
    expect(cards).toEqual(["plan-a", "plan-paid-trial"]);
    expect(container?.textContent).toContain(ruT("publicTariffs.title"));
  });

  it("a card's press goes to sign-up with the plan as the next page", async () => {
    await mount(<PublicTariffsPage />);
    act(() => {
      container?.querySelector<HTMLButtonElement>('[data-plan="plan-a"]')?.click();
    });
    expect(navigate).toHaveBeenCalledWith(`/register?next=${encodeURIComponent("/plans?plan=plan-a")}`);
  });

  it("the CTA under a card says so and goes the same way", async () => {
    await mount(<PublicTariffsPage />);
    const cta = [...(container?.querySelectorAll("button") ?? [])].find(
      (button) => button.textContent === ruT("publicTariffs.cta"),
    );
    expect(cta).toBeDefined();
    act(() => cta!.click());
    expect(navigate).toHaveBeenCalledWith(`/register?next=${encodeURIComponent("/plans?plan=plan-a")}`);
  });

  it("registration closed: the press goes to sign-in instead", async () => {
    state.registrationBlocked = true;
    await mount(<PublicTariffsPage />);
    act(() => {
      container?.querySelector<HTMLButtonElement>('[data-plan="plan-a"]')?.click();
    });
    expect(navigate).toHaveBeenCalledWith(`/sign-in?next=${encodeURIComponent("/plans?plan=plan-a")}`);
  });
});

describe("«Тарифы» on the entry screens", () => {
  it("is there when on", async () => {
    await mount(<GuestTariffsLink />);
    const link = container?.querySelector('[data-testid="guest-tariffs-link"]');
    expect(link?.getAttribute("href")).toBe("/tariffs");
    expect(link?.textContent).toBe(ruT("publicTariffs.entry"));
  });

  it("is not there when off", async () => {
    state.entry = { showTariffs: false };
    await mount(<GuestTariffsLink />);
    expect(container?.querySelector('[data-testid="guest-tariffs-link"]')).toBeNull();
  });
});

describe("the plan carried across sign-up", () => {
  it("keeps only a plan id, never a path", () => {
    expect(readGuestPlanId("cm9x0abc_12-z")).toBe("cm9x0abc_12-z");
    expect(readGuestPlanId("42")).toBe("42");
    expect(readGuestPlanId("//evil.example")).toBeNull();
    expect(readGuestPlanId("a b")).toBeNull();
    expect(readGuestPlanId(null)).toBeNull();
    expect(guestPlanDestination("../x", true)).toBe("/register");
  });
});

describe("the dictionaries", () => {
  it("say every line in Russian and in English", () => {
    const keys = ["entry", "title", "subtitle", "subtitleSignIn", "cta", "ctaSignIn", "haveAccount", "signIn"];
    const ruTariffs = (ru as unknown as { publicTariffs: Record<string, unknown> }).publicTariffs;
    const enTariffs = (en as unknown as { publicTariffs: Record<string, unknown> }).publicTariffs;
    for (const key of keys) {
      expect(typeof ruTariffs[key], key).toBe("string");
      expect(typeof enTariffs[key], key).toBe("string");
    }
  });
});
