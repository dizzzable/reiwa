import { describe, expect, it, vi } from "vitest";

import { SubscriptionNamespace } from "../../../src/infrastructure/admin-client/namespaces/subscription.js";

/**
 * The cabinet's call for the merged subscription of a plan of two parts.
 *
 * Both the path and the header names are half of a contract whose other half
 * is in the panel (`GET /internal/subscriptions/merged/:token`, which reads the
 * app's headers as `x-client-<name>`), and a typo in either is silent: the
 * panel simply does not see the header, asks Remnawave with no device in the
 * request, and a Remnawave with the HWID limit on answers "HWID not supported".
 * The literals are pinned here for that reason.
 */

function fakeTransport() {
  const request = vi.fn(async () => ({ body: "", headers: {} }));
  return { request } as unknown as { request: ReturnType<typeof vi.fn> };
}

describe("SubscriptionNamespace.readMergedSubscription", () => {
  it("GETs the panel's path and sends the app's User-Agent and device as x-client-* headers", async () => {
    const transport = fakeTransport();

    await new SubscriptionNamespace(transport as never).readMergedSubscription("AbCdEfGhIjKlMnOpQrStUvWxYz012345", {
      "user-agent": "Happ/3.1.0/ios",
      "x-hwid": "UE42LJXu4DbiCaBv",
      "x-device-os": "iOS",
      "x-ver-os": "18.3",
      "x-device-model": "Iphone 14 Pro Max",
    });

    expect(transport.request).toHaveBeenCalledTimes(1);
    const call = transport.request.mock.calls[0] as unknown[];
    expect(call[0]).toBe("GET");
    expect(call[1]).toBe("/api/internal/subscriptions/merged/AbCdEfGhIjKlMnOpQrStUvWxYz012345");
    expect(call[2]).toBeUndefined();
    expect(call[3]).toEqual({
      "x-client-user-agent": "Happ/3.1.0/ios",
      "x-client-x-hwid": "UE42LJXu4DbiCaBv",
      "x-client-x-device-os": "iOS",
      "x-client-x-ver-os": "18.3",
      "x-client-x-device-model": "Iphone 14 Pro Max",
    });
  });

  it("sends only what the app sent, and no header object at all for an app that said nothing", async () => {
    const transport = fakeTransport();
    const namespace = new SubscriptionNamespace(transport as never);

    await namespace.readMergedSubscription("token-with-agent", { "user-agent": "v2rayN/7.0" });
    await namespace.readMergedSubscription("token-silent", {});
    await namespace.readMergedSubscription("token-default");

    expect((transport.request.mock.calls[0] as unknown[])[3]).toEqual({ "x-client-user-agent": "v2rayN/7.0" });
    expect((transport.request.mock.calls[1] as unknown[])[3]).toBeUndefined();
    expect((transport.request.mock.calls[2] as unknown[])[3]).toBeUndefined();
  });

  it("never turns a caller's object into headers it was not asked to carry", async () => {
    const transport = fakeTransport();

    await new SubscriptionNamespace(transport as never).readMergedSubscription("token", {
      "user-agent": "Happ/3.1",
      "x-hwid": "line\r\nx-injected: 1",
      authorization: "Bearer other",
      "x-forwarded-for": "203.0.113.7",
    } as never);

    expect((transport.request.mock.calls[0] as unknown[])[3]).toEqual({ "x-client-user-agent": "Happ/3.1" });
  });

  it("encodes the token into the path", async () => {
    const transport = fakeTransport();

    await new SubscriptionNamespace(transport as never).readMergedSubscription("a/b?c", {});

    expect((transport.request.mock.calls[0] as unknown[])[1]).toBe("/api/internal/subscriptions/merged/a%2Fb%3Fc");
  });
});
