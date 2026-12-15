// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { SubscriptionDeletionMotion } from "@/features/dashboard/components/subscription-deletion-motion";

it.each(["success", "error"] as const)("finishes a deletion %s when the first wake is early", (status) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ now: 0 });
  vi.spyOn(performance, "now").mockImplementation(() => Math.max(0, Date.now() - 1));
  const root = createRoot(document.createElement("div"));
  const success = vi.fn();
  const restore = vi.fn();
  try {
    act(() => root.render(
      <SubscriptionDeletionMotion
        active
        visual={null}
        startedAtMs={0}
        serverStatus={status}
        serverSettledAtMs={0}
        reducedMotion={false}
        holdingLabel=""
        successLabel=""
        handoff={false}
        onSuccessExitComplete={success}
        onRestoreComplete={restore}
      >
        <div />
      </SubscriptionDeletionMotion>,
    ));
    for (let i = 0; i < 4; i++) {
      act(() => { vi.advanceTimersToNextTimer(); });
    }
    expect(success).toHaveBeenCalledTimes(status === "success" ? 1 : 0);
    expect(restore).toHaveBeenCalledTimes(status === "error" ? 1 : 0);
  } finally {
    act(() => root.unmount());
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
