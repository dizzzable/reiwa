// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import type { Subscription } from "@/types/api";
import { DEFAULT_BRANDING } from "@/types/branding";
import { resolveSubscriptionCardVisual } from "@/features/dashboard/components/subscription-card-visual";
import { SubscriptionCreationMotion } from "@/features/dashboard/components/subscription-creation-motion";

vi.mock("@/features/dashboard/components/subscription-card", () => ({ SubscriptionCardContent: () => null }));
vi.mock("@/features/dashboard/components/subscription-card-frame", () => ({ SubscriptionCardFrame: () => null }));
vi.mock("motion/react", () => ({ useReducedMotion: () => false, motion: { div: "div" } }));

describe("subscription creation on browsers with rounded clocks", () => {
  it.each([false, true])("hands off once even if timers wake a millisecond early (reduced = %s)", (reducedMotion) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.useFakeTimers({ now: 0 });
    const clock = Date.now;
    vi.spyOn(Date, "now").mockImplementation(() => Math.max(0, clock() - 1));
    const root = createRoot(document.createElement("div"));
    const complete = vi.fn();
    const stages: string[] = [];
    const subscription = { id: "ready" } as Subscription;
    try {
      act(() => root.render(
        <SubscriptionCreationMotion
          visual={resolveSubscriptionCardVisual(DEFAULT_BRANDING, 0)}
          backendReady
          readySubscription={subscription}
          reducedMotion={reducedMotion}
          planName="Demo"
          labels={{ creating: "", calibrating: "", waiting: "", ready: "", failed: "", failedHint: "" }}
          onStageChange={(stage) => { stages.push(stage); }}
          onSequenceComplete={complete}
        />,
      ));
      for (let i = 0; i < 8 && !complete.mock.calls.length; i++) {
        act(() => { vi.advanceTimersToNextTimer(); });
      }
      expect(stages).toEqual(["frame", "surface", "identity", "modules", ...(reducedMotion ? [] : ["ignition"]), "docking", "complete"]);
      expect(complete).toHaveBeenCalledExactlyOnceWith(subscription);
      expect(clock()).toBeGreaterThanOrEqual(reducedMotion ? 900 : 5600);
    } finally {
      act(() => root.unmount());
      vi.restoreAllMocks();
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});
