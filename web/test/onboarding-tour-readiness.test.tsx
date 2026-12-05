// @vitest-environment jsdom

/**
 * THE CONTROLLER WAITS FOR A PAGE, IT DOES NOT SLEEP.
 *
 * The auto-start used to be `setTimeout(…, 600)` — a fixed guess that the
 * dashboard would have drawn the first step's card by then. On a slow phone it
 * had not: the spotlight dimmed the page and ringed nothing, under a tooltip
 * about an empty spot. The wait is now the readiness decision
 * (`onboarding-tour-policy.ts`), and this file drives the real provider through
 * its four answers with the real DOM:
 *
 *   - the element is there with an area  → the tour starts, and is marked seen;
 *   - it is not there yet                → the tour waits, starts nothing, marks
 *                                          nothing, and everything queued behind
 *                                          it keeps waiting (`autoStartPending`);
 *   - it appears later                   → the tour starts on that look;
 *   - it never becomes a target inside
 *     the budget                         → the tour does NOT start and is NOT
 *                                          marked seen — it stays owed, so the
 *                                          replay in Settings still runs it.
 *
 * jsdom lays nothing out, so `support/tour-target-box.ts` gives only the tour
 * anchors a box. That is also the "zero box" case: an element in the DOM with
 * no area is not a target.
 */

import { notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  getAllSubscriptions: vi.fn(),
  setOnboardingCompleted: vi.fn(),
}));
const session = vi.hoisted(() => ({ onboardingCompleted: false as boolean }));

vi.mock("@/lib/api-client", () => api);
vi.mock("react-router", () => ({
  useLocation: () => ({ pathname: "/dashboard", search: "", hash: "", state: null, key: "k" }),
}));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("@/hooks/use-session", () => ({
  SESSION_QUERY_KEY: ["session"],
  useSession: () => ({
    session: {
      id: "u-1",
      telegramId: null,
      name: "U",
      role: "USER",
      onboardingCompleted: session.onboardingCompleted,
    },
    isLoading: false,
    isAuthenticated: true,
  }),
}));
vi.mock("motion/react", async () => {
  const { createElement } = await import("react");
  const strip = (props: Record<string, unknown>): Record<string, unknown> => {
    const { initial, animate, exit, transition, whileTap, whileHover, layout, ...rest } = props;
    return rest;
  };
  return {
    motion: new Proxy(
      {},
      { get: (_target, tag: string) => (props: Record<string, unknown>) => createElement(tag, strip(props)) },
    ),
    AnimatePresence: ({ children }: { children?: ReactNode }) => children,
  };
});

import { OnboardingTourProvider, useOnboardingContext } from "@/features/onboarding/onboarding-tour-controller";
import { ONBOARDING_TOUR_TARGET_TIMEOUT_MS } from "@/features/onboarding/onboarding-tour-policy";

import { stubTourTargetRects } from "./support/tour-target-box";

let root: Root | null = null;
let container: HTMLDivElement | null = null;

/** The tour's public state, and the «Обучение заново» way back in. */
function Probe() {
  const { isActive, autoStartPending, replayTour } = useOnboardingContext();
  return (
    <div>
      <span data-testid="tour-state">{`${String(isActive)}/${String(autoStartPending)}`}</span>
      <button data-testid="replay" onClick={replayTour}>
        replay
      </button>
    </div>
  );
}

function state(): string {
  return document.querySelector("[data-testid='tour-state']")?.textContent ?? "(none)";
}

/** The real tour's own «Пропустить», present exactly while its tooltip is. */
function skipButton(): HTMLButtonElement | undefined {
  return [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (button) => button.textContent?.trim() === "onboarding.skip",
  );
}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function mount({ withCard }: { withCard: boolean }): Promise<void> {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root?.render(
      <QueryClientProvider client={client}>
        <OnboardingTourProvider>
          {withCard ? <div data-tour="subscription-card" /> : null}
          <Probe />
        </OnboardingTourProvider>
      </QueryClientProvider>,
    );
  });
}

/** The card the tour spotlights, dropped into the page after the fact. */
function insertCardLater(): void {
  const card = document.createElement("div");
  card.dataset.tour = "subscription-card";
  document.body.append(card);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  notifyManager.setScheduler(queueMicrotask);
  window.sessionStorage.clear();
  window.localStorage.clear();
  session.onboardingCompleted = false;
  api.getAllSubscriptions.mockResolvedValue({ subscriptions: [{ id: "sub-1", status: "ACTIVE" }] });
  api.setOnboardingCompleted.mockResolvedValue({ success: true });
});

afterEach(async () => {
  if (root) {
    const mounted = root;
    await act(async () => mounted.unmount());
  }
  container?.remove();
  root = null;
  container = null;
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("the auto-start waits for the first step's element", () => {
  it("starts at once when the element is already there with an area", async () => {
    stubTourTargetRects();
    await mount({ withCard: true });

    // No timers advanced at all: the first look is synchronous, so a page that
    // was ready pays nothing for the wait.
    expect(skipButton(), "the tour did not start on a ready page").toBeDefined();
    expect(state()).toBe("true/false");
  });

  it("marks the tour seen when it starts, as before", async () => {
    stubTourTargetRects();
    await mount({ withCard: true });
    await advance(0);

    expect(api.setOnboardingCompleted).toHaveBeenCalledWith(true);
  });

  it("waits while the page has not drawn the element — and starts nothing", async () => {
    stubTourTargetRects();
    await mount({ withCard: false });
    await advance(1_000);

    expect(skipButton(), "the tour started on an empty page").toBeUndefined();
    expect(api.setOnboardingCompleted, "a tour that never ran was marked seen").not.toHaveBeenCalled();
    // Still DUE, and the rest of the cabinet keeps waiting with it: the push
    // prompt and the hints must not take their turn under a tour that is
    // about to open.
    expect(state()).toBe("false/true");
  });

  it("starts when the element arrives later", async () => {
    stubTourTargetRects();
    await mount({ withCard: false });
    await advance(300);
    expect(skipButton(), "the tour started before the page had anything to ring").toBeUndefined();

    await act(async () => insertCardLater());
    // One look later — the poll interval, not the whole budget.
    await advance(200);

    expect(skipButton(), "the tour never noticed the element appear").toBeDefined();
  });

  it("does not treat an element with a zero box as ready", async () => {
    // In the DOM, laid out to nothing — a collapsed section or a card mid-
    // animation. The spotlight refuses a zero box, so the wait must too.
    stubTourTargetRects({ width: 0, height: 0 });
    await mount({ withCard: true });
    await advance(1_000);

    expect(skipButton()).toBeUndefined();
  });

  it("gives up after the budget without starting or marking anything", async () => {
    stubTourTargetRects({ width: 0, height: 0 });
    await mount({ withCard: true });
    await advance(ONBOARDING_TOUR_TARGET_TIMEOUT_MS + 500);

    expect(skipButton(), "the tour opened on a page that never became ready").toBeUndefined();
    expect(api.setOnboardingCompleted, "a tour that never ran was marked seen").not.toHaveBeenCalled();
    // Released, though: the wait is over, so nothing may hold its own turn for
    // the rest of the visit because of a tour that is not coming.
    expect(state()).toBe("false/false");
  });

  it("leaves the tour owed, so the replay in Settings still runs it", async () => {
    // THE point of giving up rather than marking it seen: the customer with a
    // page that never drew the card keeps their tour.
    //
    // The size object is mutable on purpose — that is the page becoming ready,
    // with no second stub to unwind.
    const page = { width: 0, height: 0 };
    stubTourTargetRects(page);
    await mount({ withCard: true });
    await advance(ONBOARDING_TOUR_TARGET_TIMEOUT_MS + 500);
    expect(skipButton()).toBeUndefined();

    // «Обучение заново»: reset the flag, start the spotlight. Now the card has
    // a box to ring.
    page.width = 320;
    page.height = 180;
    await act(async () => {
      document.querySelector<HTMLButtonElement>("[data-testid='replay']")?.click();
    });
    await advance(0);

    expect(skipButton(), "the tour could not be replayed after a give-up").toBeDefined();
  });
});
