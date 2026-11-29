import { describe, expect, it } from "vitest";

import { resolveEntryBackground } from "../src/lib/auth-background";

describe("the entry-screen background", () => {
  it("draws an uploaded clip or an https still", () => {
    expect(resolveEntryBackground({ kind: "video", url: "/uploads/branding/a1b2.webm" })).toEqual({
      kind: "video",
      url: "/uploads/branding/a1b2.webm",
    });
    expect(resolveEntryBackground({ kind: "image", url: " https://cdn.example.com/entry.jpg " })).toEqual({
      kind: "image",
      url: "https://cdn.example.com/entry.jpg",
    });
  });

  it("keeps the shipped screens for none, a missing block or an address it will not load", () => {
    for (const value of [
      undefined,
      null,
      { kind: "none", url: null },
      { kind: "image", url: "http://cdn.example.com/a.jpg" },
      { kind: "video", url: "javascript:alert(1)" },
      { kind: "image", url: "/uploads/branding/../secret" },
      { kind: "gif", url: "https://cdn.example.com/a.gif" },
    ]) {
      expect(resolveEntryBackground(value)).toBeNull();
    }
  });
});
