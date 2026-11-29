// @vitest-environment jsdom
/**
 * «Мультиподписка и лимиты», the dialog behind the (i) over the devices, names
 * the limits of the selected subscription. For a subscription of two parts
 * «Лимит трафика» is two limits — each part's own — and the one figure the
 * dialog used to print is the subscription's, which reads «Безлимит» for a
 * plan whose second part is capped at 100 GB.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) =>
      options === undefined ? key : `${key}(${Object.values(options).join("|")})`,
  }),
}));
vi.mock("motion/react", () => ({
  motion: {
    div: ({ children, initial: _i, animate: _a, transition: _t, ...props }: ComponentProps<"div"> & Record<string, unknown>) => (
      <div {...props}>{children}</div>
    ),
  },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("@/lib/api-client", () => ({ deleteSubscriptionDevice: vi.fn(), regenerateSubscriptionLink: vi.fn() }));
vi.mock("@/lib/operator-time-zone", () => ({ useOperatorTimeZone: () => "UTC" }));

import { DevicesList } from "../src/features/dashboard/components/devices-list";
import { readSubscriptionParts } from "../src/lib/subscription-parts";

let root: Root | null = null;
let container: HTMLDivElement | null = null;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  document.body.innerHTML = "";
});

/** The list with its limits dialog open — the (i) tapped. */
function openLimits(props: Partial<ComponentProps<typeof DevicesList>>): string {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <QueryClientProvider client={new QueryClient()}>
        <DevicesList devices={[]} isLoading={false} subscriptionId="sub-1" deviceLimit={3} {...props} />
      </QueryClientProvider>,
    );
  });
  const info = document.querySelector<HTMLButtonElement>('[aria-label="devices.multiInfoAria"]');
  expect(info, "the (i) button is not there").not.toBeNull();
  act(() => info?.click());
  return document.body.textContent ?? "";
}

describe("the limits dialog", () => {
  it("names each part's own traffic limit for a subscription of two parts", () => {
    const parts = readSubscriptionParts({
      parts: [
        { key: "primary", label: "Обычные", trafficLimit: null, trafficUsed: 35, limited: false, shownInApp: true },
        { key: "secondary", label: "", trafficLimit: 100, trafficUsed: 12, limited: false, shownInApp: false },
      ],
    });
    openLimits({ trafficLimit: null, trafficParts: parts });

    const lines = [...document.querySelectorAll<HTMLElement>("[data-traffic-limit-part]")];
    expect(lines.map((line) => line.dataset["trafficLimitPart"])).toEqual(["primary", "secondary"]);
    expect(lines[0]?.textContent).toBe("devices.multiInfoTrafficLimit · Обычныеdevices.unlimited");
    // A part with no caption is numbered, and its limit is its own 100, not the subscription's «Безлимит».
    expect(lines[1]?.textContent).toBe(
      "devices.multiInfoTrafficLimit · subscriptionParts.secondarydevices.multiInfoTrafficValue(100)",
    );
  });

  it("control: a subscription without parts keeps its one line", () => {
    const text = openLimits({ trafficLimit: 50 });

    expect(document.querySelector("[data-traffic-limit-part]")).toBeNull();
    expect(text).toContain("devices.multiInfoTrafficLimit");
    expect(text).toContain("devices.multiInfoTrafficValue(50)");
  });
});
