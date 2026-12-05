/**
 * Where the first step's element is on the page, right now.
 *
 * The auto-start asks this in a bounded loop instead of sleeping a fixed 600 ms
 * (`onboarding-tour-policy.ts`). Kept apart from the policy: the decision is a
 * pure function over numbers, and this is the single line of DOM it needs.
 */

import type { OnboardingTourTargetBox } from "./onboarding-tour-policy";

/** The box, or null when the page has no element for this selector. */
export function measureOnboardingTourTarget(
  selector: string | null | undefined,
): OnboardingTourTargetBox | null {
  if (typeof selector !== "string" || selector.length === 0) return null;
  if (typeof document === "undefined") return null;
  const element = document.querySelector(selector);
  if (element === null) return null;
  const rect = element.getBoundingClientRect();
  return { width: rect.width, height: rect.height };
}
