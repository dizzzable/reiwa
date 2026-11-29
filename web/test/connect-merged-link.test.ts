// @vitest-environment jsdom

/**
 * «Подключить» for a subscription of two parts never leaves the cabinet.
 *
 * Its link is the cabinet's own merged one (`<cabinet>/sub/m/<token>`): an app
 * asking it gets both parts' servers, a browser asking it is sent back to the
 * cabinet — there is no subscription page behind it. The operator's switch
 * starts in the OFF position, where «Подключить» opens the subscription's
 * external page in a new tab; for this subscription that tab would land on the
 * home page it was tapped on, with no way to the link, the QR code or an app.
 *
 * The BFF marks exactly the rows whose `url` it rewrote by leaving
 * `mergedLinkToken` on them, and the door reads that mark in the one place
 * every way into connecting goes through. A subscription without the mark
 * still obeys the switch, to the letter — those are the controls.
 */
import { createHash } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";

const openExternalUrl = vi.hoisted(() => vi.fn());
vi.mock("@/lib/utils", () => ({ openExternalUrl }));

import {
  CONNECT_PAGE_QUERY_KEY,
  connectDoorFor,
  openConnectDoorForHint,
  openConnectDoorFromTap,
  openConnectDoorWithoutGesture,
} from "@/features/dashboard/connect-door";
import { buildDeepLink, readCatalog, type ConnectButton } from "@/features/connect/connect-catalog";
import {
  readTrampolinePayload,
  trampolineUrl,
  verifyTrampolinePayload,
} from "@/features/connect/connect-trampoline";
import { subscriptionQueryKeys } from "@/lib/subscription-query-keys";
import type { Subscription } from "@/types/api";

/** As much of a subscription as the door and the help banner read. */
type Row = Pick<Subscription, "id" | "createdAt" | "url" | "mergedLinkToken" | "connectHelp"> & { url: string };

const TOKEN = "Zk3_q-7XbT0aYw9LmN2pQr5sUv8xC1dE";
const TWO_PARTS: Row = {
  id: "cmtwoparts",
  createdAt: "2026-11-20T10:00:00.000Z",
  url: `https://cabinet.example.test/sub/m/${TOKEN}`,
  mergedLinkToken: TOKEN,
  connectHelp: { pending: true, banner: false },
};
const ONE_PART: Row = {
  id: "cmonepart",
  createdAt: "2026-11-20T10:00:00.000Z",
  url: "https://sub.example.test/s/AbC123",
  connectHelp: { pending: true, banner: false },
};

let navigate: ReturnType<typeof vi.fn>;

beforeEach(() => {
  navigate = vi.fn();
  openExternalUrl.mockClear();
});

describe("the door for one subscription", () => {
  it("is the cabinet's screen for a merged link, whatever the switch says — or has not said yet", () => {
    expect(connectDoorFor("external", TWO_PARTS)).toBe("internal");
    expect(connectDoorFor("internal", TWO_PARTS)).toBe("internal");
    expect(connectDoorFor(null, TWO_PARTS)).toBe("internal");
  });

  it("is the switch for every other subscription, the unanswered one included", () => {
    expect(connectDoorFor("external", ONE_PART)).toBe("external");
    expect(connectDoorFor("internal", ONE_PART)).toBe("internal");
    expect(connectDoorFor(null, ONE_PART)).toBeNull();
    expect(connectDoorFor("external", null)).toBe("external");
    expect(connectDoorFor("external", { mergedLinkToken: "" })).toBe("external");
  });
});

describe("with the operator's switch off", () => {
  it("a tap on «Подключить» opens the cabinet's screen for the two-part subscription", () => {
    openConnectDoorFromTap("external", TWO_PARTS, navigate as never);

    expect(navigate.mock.calls).toEqual([["/subscription/connect?subscriptionId=cmtwoparts"]]);
    // Not the merged link in a new tab: a browser there is bounced to the cabinet.
    expect(openExternalUrl).not.toHaveBeenCalled();
  });

  it("control: a one-part subscription still opens its external page", () => {
    openConnectDoorFromTap("external", ONE_PART, navigate as never);

    expect(openExternalUrl).toHaveBeenCalledWith("https://sub.example.test/s/AbC123");
    expect(navigate).not.toHaveBeenCalled();
  });

  it("a deep link opens the screen with no tap, where the external page would only be pointed at", () => {
    expect(openConnectDoorWithoutGesture("external", TWO_PARTS, navigate as never)).toBe("navigated");
    expect(navigate.mock.calls).toEqual([["/subscription/connect?subscriptionId=cmtwoparts"]]);

    navigate.mockClear();
    expect(openConnectDoorWithoutGesture("external", ONE_PART, navigate as never)).toBe("highlight");
    expect(navigate).not.toHaveBeenCalled();
  });

  it("the pop-up's `@connect` opens the screen for the two-part subscription waiting for help", () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(CONNECT_PAGE_QUERY_KEY, { connectScreenEnabled: false });
    client.setQueryData(subscriptionQueryKeys.all, { subscriptions: [TWO_PARTS] });

    openConnectDoorForHint(navigate as never, client);

    expect(navigate.mock.calls).toEqual([["/subscription/connect?subscriptionId=cmtwoparts"]]);
    expect(openExternalUrl).not.toHaveBeenCalled();
    client.clear();
  });
});

/**
 * Everything past the door reads `url` and nothing else, so the merged link is
 * what an app is handed. The one place a link is INSPECTED on the way is the
 * public `/connect/open` page — the hop out of a Telegram Mini App — and it has
 * to accept this one exactly as it accepts Remnawave's.
 */
describe("the merged link on its way into an app", () => {
  const MERGED = TWO_PARTS.url;
  /** Any 32 bytes in base64url: the page checks the SHAPE here, the cabinet checks the value. */
  const SIGNATURE = createHash("sha256").update("signature-shaped", "utf8").digest("base64url");

  function button(template: string, encode: "raw" | "component"): ConnectButton {
    return { kind: "deepLink", label: { ru: "Добавить" }, template, encode } as ConnectButton;
  }
  const RAW = button("happ://add/{{SUBSCRIPTION_LINK}}", "raw");
  const ENCODED = button("shopvpn://import?url={{SUBSCRIPTION_LINK}}", "component");
  const CATALOG = readCatalog({
    platforms: [
      {
        id: "ios",
        title: { ru: "iPhone" },
        apps: [
          {
            id: "apps",
            name: "apps",
            iconKey: null,
            featured: false,
            steps: [{ title: { ru: "Добавление" }, body: null, iconKey: null, buttons: [RAW, ENCODED] }],
          },
        ],
      },
    ],
    icons: {},
    connectScreenEnabled: false,
  });

  it("is what an «add to app» button carries, raw or encoded as the template needs", () => {
    expect(buildDeepLink(RAW, MERGED)).toBe(`happ://add/${MERGED}`);
    expect(buildDeepLink(ENCODED, MERGED)).toBe(`shopvpn://import?url=${encodeURIComponent(MERGED)}`);
  });

  it("crosses `/connect/open` unchanged, and the operator's catalog vouches for it", () => {
    expect(CATALOG).not.toBeNull();
    for (const link of [buildDeepLink(RAW, MERGED), buildDeepLink(ENCODED, MERGED)]) {
      const address = trampolineUrl("https://cabinet.example.test", {
        link: link ?? "",
        subscriptionUrl: MERGED,
        signature: SIGNATURE,
      });
      const payload = readTrampolinePayload(new URL(address).hash);

      expect(payload).toEqual({ link, subscriptionUrl: MERGED, signature: SIGNATURE });
      expect(payload !== null && verifyTrampolinePayload(CATALOG, payload)).toBe(true);
    }
  });
});
