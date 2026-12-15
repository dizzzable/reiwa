import { afterEach, describe, expect, it, vi } from "vitest";
import { navIntent, navLoaders, warmNavPage } from "../src/components/layout/nav-loaders";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("navigation code warming", () => {
  it("works without the Network Information API and never waits on the import", () => {
    vi.stubGlobal("navigator", {});
    const load = vi.spyOn(navLoaders, "/settings").mockImplementation(() => new Promise(() => {}));
    const intent = navIntent("/settings", false);
    expect(load).not.toHaveBeenCalled();
    expect(intent.onPointerDown?.()).toBeUndefined();
    expect(load).toHaveBeenCalledOnce();
    expect(navIntent("/settings", true)).toEqual({});
    expect(intent).not.toHaveProperty("onClick");
  });

  it("lets a subsequent keyboard activation retry after a failed hint", async () => {
    vi.stubGlobal("navigator", { onLine: true });
    const load = vi.spyOn(navLoaders, "/settings").mockRejectedValueOnce(new Error("offline"))
      .mockRejectedValueOnce(new Error("retry reached"));
    navIntent("/settings", false).onFocus?.();
    await expect(navLoaders["/settings"]()).rejects.toThrow("retry reached");
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("skips speculation offline, in data saver and outside built-in destinations", () => {
    const load = vi.spyOn(navLoaders, "/plans");
    vi.stubGlobal("navigator", { onLine: false });
    warmNavPage("/plans");
    vi.stubGlobal("navigator", { connection: { saveData: true } });
    warmNavPage("/plans");
    vi.stubGlobal("navigator", { onLine: true });
    warmNavPage("toString");
    warmNavPage("/plans?coupon=demo");
    expect(load).not.toHaveBeenCalled();
  });
});
