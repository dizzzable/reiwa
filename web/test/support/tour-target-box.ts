/**
 * A real box for the tour's anchors, in a page jsdom never laid out.
 *
 * The onboarding tour now waits for its first step's element to have an AREA
 * before it starts (`onboarding-tour-policy.ts`). jsdom computes no layout at
 * all: every `getBoundingClientRect()` is 0×0, so a page that plainly contains
 * `[data-tour="subscription-card"]` reads as "nothing to spotlight yet" and the
 * tour waits out its whole budget. These helpers give the anchors a box, and
 * only the anchors — everything else keeps jsdom's zeros.
 */

import { vi } from "vitest";

export interface TourTargetSize {
  readonly width: number;
  readonly height: number;
}

/** What `getBoundingClientRect()` returns in jsdom, with a size. */
export function boxRect({ width, height }: TourTargetSize, left = 0, top = 0): DOMRect {
  return {
    x: left,
    y: top,
    width,
    height,
    top,
    left,
    right: left + width,
    bottom: top + height,
    toJSON: () => ({}),
  } as DOMRect;
}

/**
 * Makes every `[data-tour]` element report `size` (320×180 unless a case says
 * otherwise), and every other element report jsdom's own 0×0.
 *
 * `vi.spyOn` is used so `vi.restoreAllMocks()` (or `mockRestore`) puts the
 * prototype back — a leaked spy would follow the file's later cases.
 */
export function stubTourTargetRects(size: TourTargetSize = { width: 320, height: 180 }): void {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
    this: Element,
  ): DOMRect {
    return this.matches("[data-tour]") ? boxRect(size) : boxRect({ width: 0, height: 0 });
  });
}
