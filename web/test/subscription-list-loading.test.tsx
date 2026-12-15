// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SubscriptionListLoading } from "../src/features/dashboard/components/subscription-list-loading";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
describe("dashboard subscription read", () => {
  let root: Root;
  let container: HTMLDivElement;
  const refresh = vi.fn();
  const retry = vi.fn();
  function show() {
    act(() => root.render(
      <SubscriptionListLoading onRefresh={refresh} onRetry={retry} />,
    ));
  }

  async function advance(ms: number) {
    await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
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

  it("reserves space without flashing a loader on a quick response", async () => {
    show();
    await advance(199);
    expect(container.querySelector('[role="status"]')).toBeNull();
    expect(container.querySelector("[data-creation-stage]")).toBeNull();
    act(() => root.render(null));
    await advance(30_000);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("only shows status while waiting and cancels all remaining retries on arrival", async () => {
    show();
    await advance(200);
    expect(container.textContent).toContain("subscriptionLoading.loading");
    await advance(9_800);
    expect(container.textContent).toContain("subscriptionLoading.sync");
    expect(refresh).toHaveBeenCalledTimes(1);
    await advance(5_000);
    expect(container.textContent).toContain("subscriptionLoading.slow");
    act(() => root.render(null));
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
    expect(refresh).toHaveBeenCalledTimes(2);
    container.querySelector("button")!.click();
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
