// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SubscriptionListLoading } from "../src/features/dashboard/components/subscription-list-loading";
import type { Subscription } from "../src/types/api";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("@/lib/branding-provider", () => ({ useBranding: () => ({ branding: {} }) }));
vi.mock("motion/react", () => ({
  useReducedMotion: () => false,
  motion: {
    div: ({ children, "data-creation-stage": stage }: { children?: ReactNode; "data-creation-stage"?: string }) =>
      <div data-stage={stage}>{children}</div>,
  },
}));
vi.mock("@/features/dashboard/components/subscription-card-frame", () => ({
  SubscriptionCardFrame: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/features/dashboard/components/subscription-card", () => ({
  SubscriptionCardContent: () => <span>ready card</span>,
}));

describe("first dashboard subscription read", () => {
  let root: Root;
  let container: HTMLDivElement;
  const complete = vi.fn();
  const refresh = vi.fn();
  const retry = vi.fn();
  const first = { id: "one" } as Subscription;

  function show(result?: Subscription | null) {
    act(() => root.render(
      <SubscriptionListLoading first={result} onComplete={complete} onRefresh={refresh} onRetry={retry} />,
    ));
  }

  async function advance(ms: number) {
    // Each checkpoint schedules the next timer in a React effect.
    for (let left = ms; left > 0; left -= 100) {
      await act(async () => { await vi.advanceTimersByTimeAsync(Math.min(left, 100)); });
    }
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    container = document.createElement("div");
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it.each([first, null])("finishes the full sequence even for a cached answer: %j", async (answer) => {
    show(answer);
    await advance(5_599);
    expect(complete).not.toHaveBeenCalled();
    await advance(1);
    expect(complete).toHaveBeenCalledTimes(1);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("waits for a slow list and hands off without rebuilding the card", async () => {
    show();
    await advance(10_000);
    expect(container.textContent).toContain("subscriptionLoading.sync");
    expect(refresh).toHaveBeenCalledTimes(1);
    await advance(5_000);
    expect(container.textContent).toContain("subscriptionLoading.slow");
    show(first);
    expect(container.textContent).toContain("ready card");
    await advance(900);
    expect(complete).toHaveBeenCalledTimes(1);
    await advance(15_000);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(container.querySelector("button")).toBeNull();
  });

  it("does not claim the list is empty during an outage and offers a retry after 30 s", async () => {
    show();
    await advance(29_999);
    expect(container.querySelector("button")).toBeNull();
    await advance(1);
    expect(container.textContent).toContain("subscriptionLoading.timeout");
    expect(complete).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalledTimes(2);
    container.querySelector("button")!.click();
    expect(retry).toHaveBeenCalledTimes(1);
    show(null);
    expect(complete).toHaveBeenCalledTimes(1);
  });
});
