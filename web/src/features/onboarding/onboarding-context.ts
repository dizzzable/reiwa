import { createContext, useContext } from "react";

export interface OnboardingContextValue {
  /** Programmatically start (or restart) the spotlight tour (real mode). */
  startTour: () => void;
  /** Reset the completed flag and immediately replay the tour. */
  replayTour: () => void;
  /** Open the demo tutorial (sample data) — used when the trial is declined. */
  startDemo: () => void;
  /** The spotlight tour is on screen now. */
  isActive: boolean;
  /**
   * The tour MAY start by itself: this customer has not seen it, they are on
   * the dashboard, and nothing has yet ruled it out — including the moment
   * before the subscription list has answered, which is the beat a hint used
   * to slip through. False once it has started — `isActive` says so then —
   * and for the rest of this provider's life after that.
   *
   * For anything that must not appear under the tour: the push prompt and the
   * hint controller both wait while `isActive || autoStartPending`.
   *
   * TRUE while a hint is on screen, deliberately: the tour is not about to
   * start then, it is WAITING for that hint — and everything that must not
   * appear under the tour has to keep waiting with it. Reading it the other
   * way cost the push prompt its one shot per browser, spent under a modal.
   */
  autoStartPending: boolean;
}

export const OnboardingContext = createContext<OnboardingContextValue>({
  startTour: () => {},
  replayTour: () => {},
  startDemo: () => {},
  isActive: false,
  autoStartPending: false,
});

export function useOnboardingContext() {
  return useContext(OnboardingContext);
}
