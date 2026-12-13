import { SUBSCRIPTION_CREATION_TIMING } from "../dashboard/components/subscription-card-motion-policy.js";

export interface OnboardingTourAutoStartInput {
  readonly pathname: string;
  readonly shouldAutoStart: boolean;
  readonly hasActiveSubscription: boolean;
  /** A subscription card is still running its creation handoff. */
  readonly hasPendingProvisioning: boolean;
  /** A cabinet hint — modal or toast — is on screen right now. */
  readonly hintOnScreen: boolean;
}

/**
 * The tutorial spotlights the real subscription card, so it must wait until a
 * transient creation card has handed off to its Remnawave-backed counterpart.
 *
 * …and it must not open ON TOP of a hint that is already up. Both are raised
 * by the same moment — a finished purchase — and until 21.09.2026 neither
 * knew about the other: «Готово! Подписка оформлена» drew, and the spotlight
 * then dimmed the whole page including that modal, leaving the customer two
 * overlapping things to read.
 *
 * The rule is that the tutorial goes first, and it takes both directions to
 * hold it. The hint waits for the tour in `hint-controller.tsx`; this clause
 * is the other one, for the race the hint won — the tour stays DUE (it is
 * marked seen when it starts, not when it becomes due) and starts as soon as
 * the hint is closed. See `hint-presence.ts`.
 */
export function shouldAutoStartOnboardingTour({
  pathname,
  shouldAutoStart,
  hasActiveSubscription,
  hasPendingProvisioning,
  hintOnScreen,
}: OnboardingTourAutoStartInput): boolean {
  return (
    pathname === "/dashboard" &&
    shouldAutoStart &&
    hasActiveSubscription &&
    !hasPendingProvisioning &&
    !hintOnScreen
  );
}

/**
 * How long the auto-start waits for the page to become ready.
 *
 * The tour used to sleep 600 ms and then start regardless. On a fast device the
 * first step's card was there; on a slow one the spotlight opened onto a page
 * that had not drawn the card yet, ringed nothing, and dimmed the whole screen
 * under a tooltip pointing at an empty spot. A fixed number cannot tell the two
 * apart — the page can only be asked.
 */
// The data can arrive before the dashboard finishes revealing the first card.
export const ONBOARDING_TOUR_TARGET_TIMEOUT_MS = SUBSCRIPTION_CREATION_TIMING.waiting + 5_000;

/** How often the wait asks. Cheap: one `querySelector` + one rect. */
export const ONBOARDING_TOUR_TARGET_POLL_MS = 100;

/**
 * The box the first step's element occupies, as measured in the page.
 * Zero on either axis means there is nothing to ring: the element is detached,
 * collapsed, or hidden.
 */
export interface OnboardingTourTargetBox {
  readonly width: number;
  readonly height: number;
}

/**
 * Can the first step be spotlighted right now?
 *
 * Both axes, because that is the same test the spotlight itself applies before
 * it draws a ring (`spotlight-overlay.tsx`). An element that is in the DOM with
 * a zero box is not a target.
 */
export function onboardingTourTargetIsReady(
  box: OnboardingTourTargetBox | null | undefined,
): boolean {
  return box !== null && box !== undefined && box.width > 0 && box.height > 0;
}

/**
 * What the auto-start should do, one beat at a time.
 *
 *   - `not-due` — the conditions say no (another page, seen already, no active
 *     subscription, a card still being made, a hint on screen).
 *   - `wait` — due, but the page has not drawn the first step's element yet.
 *     The tour stays due: nothing is marked seen, nothing is started.
 *   - `start` — due and the element is there with an area to ring.
 *   - `give-up` — due, and the wait ran out. The tour must NOT start on an
 *     empty page, and it must NOT be marked seen either: it stays owed, and
 *     «Обучение заново» in Settings can still run it later.
 *
 * `give-up` is what keeps a slow page from burning the customer's one
 * auto-start, which is the whole reason this is a decision and not a
 * `setTimeout`.
 */
export type OnboardingTourStartDecision = "not-due" | "wait" | "start" | "give-up";

export interface OnboardingTourStartInput extends OnboardingTourAutoStartInput {
  /** The first step's element, measured now; null when the page has none. */
  readonly targetBox: OnboardingTourTargetBox | null;
  /** How long the wait has been running. */
  readonly waitedMs: number;
}

export function decideOnboardingTourStart({
  targetBox,
  waitedMs,
  ...conditions
}: OnboardingTourStartInput): OnboardingTourStartDecision {
  if (!shouldAutoStartOnboardingTour(conditions)) return "not-due";
  if (onboardingTourTargetIsReady(targetBox)) return "start";
  return waitedMs >= ONBOARDING_TOUR_TARGET_TIMEOUT_MS ? "give-up" : "wait";
}

export interface OnboardingTourOverlayWaitInput {
  readonly pathname: string;
  readonly shouldAutoStart: boolean;
  readonly hasActiveSubscription: boolean;
  readonly hasPendingProvisioning: boolean;
  /**
   * The dashboard's subscription list has come back — with rows, without
   * them, with an error, or paused because the browser is offline. All four
   * count as answered: the tour will not start off any of them, so nothing
   * should wait for them either. Only a read still genuinely in flight is
   * worth waiting out.
   */
  readonly subscriptionsAnswered: boolean;
}

// NOTE the field this input does NOT have: `hintOnScreen`. A hint holding the
// screen does not mean the tour is not coming — it means the tour is WAITING,
// and everything that must not appear under the tour has to keep waiting with
// it. Reading it here cost the push prompt its one shot: with the hint up,
// `autoStartPending` went false, the card decided its turn had come, wrote
// `shown` and cleared its eligibility — all of it underneath a modal the
// customer had not closed yet, and before the tour it was supposed to follow.
// The card is once per browser. There is no second one.

/**
 * Might the tutorial still open by itself on this screen?
 *
 * Asked by anything that must not draw under it — the push prompt and the
 * cabinet hint — and deliberately WIDER than the question above.
 *
 * The difference is the whole repair. `shouldAutoStartOnboardingTour` needs
 * an active subscription, and on a fresh dashboard that answer arrives a
 * beat after the page does. In that beat the tour is not due, not pending,
 * and not anything — so a hint raised at mount sailed straight through the
 * wait and drew, and the tour then opened on top of it a moment later. That
 * is the overlap in the recording: not a tour that ignored a hint, but a
 * hint that asked whether the tour was coming before the tour could know.
 *
 * So an UNANSWERED list means «wait»: the customer has not seen the tour and
 * is on the dashboard, and that is enough to hold a hint for the fraction of
 * a second the read takes. Bounded by the query itself — rows, no rows or an
 * error all end the wait.
 *
 * `hasPendingProvisioning` is NOT treated that way, and that asymmetry is
 * deliberate: a provisioning receipt lives for 24 hours and an abandoned one
 * really does linger, so waiting on it could hold a hint for a day. The tour
 * simply starts later there, and `hintOnScreen` in the start decision is what
 * stops it landing on anything.
 *
 * There is no deadlock in a hint waiting while a hint is on screen: the one
 * ON SCREEN is not waiting for anything, and closing it is what moves
 * everything else along — tour first, then whatever was queued behind it.
 */
export function onboardingTourMayStillStart({
  pathname,
  shouldAutoStart,
  subscriptionsAnswered,
  hasActiveSubscription,
  hasPendingProvisioning,
}: OnboardingTourOverlayWaitInput): boolean {
  if (pathname !== "/dashboard" || !shouldAutoStart) return false;
  if (!subscriptionsAnswered) return true;
  return hasActiveSubscription && !hasPendingProvisioning;
}
