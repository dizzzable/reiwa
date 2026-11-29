import { describe, expect, it } from "vitest";

import { gatewayIconUrl, gatewayLabel } from "../src/lib/gateway-display";

describe("Cashera in the cabinet", () => {
  it("is shown under its own name and with its own logo", () => {
    expect(gatewayLabel("CASHERA")).toBe("Cashera");
    expect(gatewayIconUrl("CASHERA")).toContain("cashera");
  });
});
