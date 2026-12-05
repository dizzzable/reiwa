import { describe, expect, it } from "vitest";

import {
  decideOnboardingTourStart,
  ONBOARDING_TOUR_TARGET_TIMEOUT_MS,
  onboardingTourMayStillStart,
  onboardingTourTargetIsReady,
  shouldAutoStartOnboardingTour,
} from "../../web/src/features/onboarding/onboarding-tour-policy.js";

describe("onboarding tour policy", () => {
  const eligibleDashboard = {
    pathname: "/dashboard",
    shouldAutoStart: true,
    hasActiveSubscription: true,
    hasPendingProvisioning: false,
    hintOnScreen: false,
  };

  it("starts the tour for a ready subscription on the dashboard", () => {
    expect(shouldAutoStartOnboardingTour(eligibleDashboard)).toBe(true);
  });

  it("waits for the creation animation to hand off before starting", () => {
    expect(
      shouldAutoStartOnboardingTour({
        ...eligibleDashboard,
        hasPendingProvisioning: true,
      }),
    ).toBe(false);
  });

  it("waits for a hint that is already on screen", () => {
    // The two are raised by the same moment — a finished purchase — and
    // until 21.09.2026 the spotlight opened straight over «Готово! Подписка
    // оформлена», dimming a modal it could not see. The tour stays DUE while
    // it waits: `markCompleted` runs when it starts, not when it becomes due,
    // so closing the hint lets it through.
    expect(
      shouldAutoStartOnboardingTour({
        ...eligibleDashboard,
        hintOnScreen: true,
      }),
    ).toBe(false);
  });

  it("never auto-starts outside the dashboard or without an active subscription", () => {
    expect(
      shouldAutoStartOnboardingTour({
        ...eligibleDashboard,
        pathname: "/settings",
      }),
    ).toBe(false);
    expect(
      shouldAutoStartOnboardingTour({
        ...eligibleDashboard,
        hasActiveSubscription: false,
      }),
    ).toBe(false);
  });
});

describe("what everything else has to wait for", () => {
  const overlayWait = {
    pathname: "/dashboard",
    shouldAutoStart: true,
    subscriptionsAnswered: true,
    hasActiveSubscription: true,
    hasPendingProvisioning: false,
  };

  it("keeps overlays waiting while a hint holds the screen", () => {
    // THE ASYMMETRY, and it cost the push prompt its one shot per browser.
    // A hint on screen means the tour is WAITING, not that it is not coming —
    // so the tour itself must not start, and everything that must not appear
    // under the tour must keep waiting with it. Read the other way, the push
    // card decided its turn had come, wrote «shown» and cleared its
    // eligibility underneath a modal the customer had not closed yet.
    expect(
      shouldAutoStartOnboardingTour({ ...overlayWait, hintOnScreen: true }),
      "the tour started over a hint",
    ).toBe(false);
    expect(
      onboardingTourMayStillStart(overlayWait),
      "overlays stopped waiting while the tour was queued behind a hint",
    ).toBe(true);
  });

  it("waits out a subscription list that has not answered", () => {
    // The beat the whole repair is about: on a fresh dashboard the answer
    // arrives after the page does, and in that beat the tour is not due by
    // the start rule — so a hint asked before the tour could know.
    expect(
      onboardingTourMayStillStart({
        ...overlayWait,
        subscriptionsAnswered: false,
        hasActiveSubscription: false,
      }),
    ).toBe(true);
  });

  it("stops waiting once the answer rules the tour out", () => {
    // ANTI-VACUITY, and the bound on the wait. An answered read with no
    // active subscription, and any page that is not the dashboard, end it —
    // otherwise a customer without a subscription would never see a hint.
    expect(
      onboardingTourMayStillStart({ ...overlayWait, hasActiveSubscription: false }),
    ).toBe(false);
    expect(onboardingTourMayStillStart({ ...overlayWait, pathname: "/settings" })).toBe(false);
    expect(onboardingTourMayStillStart({ ...overlayWait, shouldAutoStart: false })).toBe(false);
    // A stuck provisioning receipt lives 24 hours; waiting on it would hold a
    // hint for a day, so it ends the wait too — the tour simply starts later,
    // and the hint-on-screen rule is what stops it landing on anything.
    expect(
      onboardingTourMayStillStart({ ...overlayWait, hasPendingProvisioning: true }),
    ).toBe(false);
  });
});

/**
 * WHEN THE PAGE IS READY — the replacement for the blind 600 ms sleep.
 *
 * The dashboard can say "tour due" before it has drawn the card the first step
 * points at (an async subscription read, a font swap, a slow phone). The old
 * code slept a fixed 600 ms and started anyway: the overlay dimmed the page and
 * ringed nothing, under a tooltip about an empty spot. So the start is now a
 * decision asked one beat at a time, and every answer is spelled out here.
 */
describe("the readiness decision that replaced the 600 ms sleep", () => {
  const due = {
    pathname: "/dashboard",
    shouldAutoStart: true,
    hasActiveSubscription: true,
    hasPendingProvisioning: false,
    hintOnScreen: false,
  } as const;
  const drawn = { width: 320, height: 180 };

  it("starts the moment the first step's element has an area", () => {
    expect(decideOnboardingTourStart({ ...due, targetBox: drawn, waitedMs: 0 })).toBe("start");
  });

  it("waits while the element is missing, and never starts on it", () => {
    expect(decideOnboardingTourStart({ ...due, targetBox: null, waitedMs: 0 })).toBe("wait");
    expect(decideOnboardingTourStart({ ...due, targetBox: null, waitedMs: 900 })).toBe("wait");
  });

  it("does not treat an element with a zero box as a target", () => {
    // In the DOM and invisible — a card mid-animation, a collapsed section, a
    // sheet that has not been laid out. The spotlight itself refuses to ring a
    // zero box (`spotlight-overlay.tsx`), so the start must refuse it too.
    expect(onboardingTourTargetIsReady({ width: 0, height: 180 })).toBe(false);
    expect(onboardingTourTargetIsReady({ width: 320, height: 0 })).toBe(false);
    expect(onboardingTourTargetIsReady({ width: 0, height: 0 })).toBe(false);
    expect(onboardingTourTargetIsReady(null)).toBe(false);
    expect(onboardingTourTargetIsReady(undefined)).toBe(false);
    expect(onboardingTourTargetIsReady(drawn)).toBe(true);
    expect(
      decideOnboardingTourStart({ ...due, targetBox: { width: 0, height: 0 }, waitedMs: 0 }),
    ).toBe("wait");
  });

  it("gives up when the wait runs out instead of opening on an empty page", () => {
    // The bound, on and past the limit. `give-up` is not `start` — the
    // controller must leave the tour owed and let «Обучение заново» run it.
    expect(
      decideOnboardingTourStart({
        ...due,
        targetBox: null,
        waitedMs: ONBOARDING_TOUR_TARGET_TIMEOUT_MS - 1,
      }),
    ).toBe("wait");
    expect(
      decideOnboardingTourStart({
        ...due,
        targetBox: null,
        waitedMs: ONBOARDING_TOUR_TARGET_TIMEOUT_MS,
      }),
    ).toBe("give-up");
  });

  it("still starts on the last beat of the budget when the element arrives", () => {
    // The other side of the bound: giving up must not be a reason to skip a
    // page that did become ready inside it.
    expect(
      decideOnboardingTourStart({
        ...due,
        targetBox: drawn,
        waitedMs: ONBOARDING_TOUR_TARGET_TIMEOUT_MS + 5_000,
      }),
    ).toBe("start");
  });

  it("is not due at all while any of the start conditions says no", () => {
    // The four conditions the tour already had keep their meaning: this
    // decision only answers "is the page ready", it does not relax them.
    const ready = { targetBox: drawn, waitedMs: 0 };
    expect(decideOnboardingTourStart({ ...due, ...ready, pathname: "/settings" })).toBe("not-due");
    expect(decideOnboardingTourStart({ ...due, ...ready, shouldAutoStart: false })).toBe("not-due");
    expect(
      decideOnboardingTourStart({ ...due, ...ready, hasActiveSubscription: false }),
    ).toBe("not-due");
    expect(
      decideOnboardingTourStart({ ...due, ...ready, hasPendingProvisioning: true }),
    ).toBe("not-due");
    expect(decideOnboardingTourStart({ ...due, ...ready, hintOnScreen: true })).toBe("not-due");
  });
});
