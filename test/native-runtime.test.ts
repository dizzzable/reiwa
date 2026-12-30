import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";

import { nativeRuntime } from "../src/infrastructure/native-runtime.js";

describe("approved module retrieval", () => {
  it("authenticates every request and discards stale or replayed replies", async () => {
    const secret = "s".repeat(32);
    let version = 1;
    let calls = 0;
    let compiled = 0;
    let replay: unknown;
    let repeat = false;
    const runtime = nativeRuntime(async ({ nonce, known }) => {
      calls++;
      if (repeat) return replay;
      const key = "test:" + version + ":" + "f".repeat(64);
      const server = known === key ? undefined : { index: key, part: "node" };
      const web = known === key ? undefined : { index: key, part: "ui" };
      const proof = createHmac("sha256", secret).update(JSON.stringify([
        "native36", nonce, key, server?.index, server?.part, web?.index, web?.part,
      ])).digest("hex");
      return replay = { proof, key, server, web };
    }, secret, (leaf, role) => {
      expect(leaf.part).toBe(role === "bff" ? "node" : "ui");
      return leaf.part;
    }, () => {
      compiled++;
      return () => ({});
    });
    const first = await runtime();
    expect((await runtime()).unit).toBe(first.unit);
    expect(compiled).toBe(1);
    version++;
    expect((await runtime()).unit).not.toBe(first.unit);
    repeat = true;
    await expect(runtime()).rejects.toThrow("NATIVE_UNAVAILABLE");
    repeat = false;
    await runtime();
    expect(compiled).toBe(3);
    expect(calls).toBe(5);
  });

  it("rejects a missing internal secret or incorrect proof before executing code", async () => {
    let calls = 0;
    const runtime = nativeRuntime(async () => ({ key: "x:1:" + "0".repeat(64), proof: "0".repeat(64) }),
      "x".repeat(32), () => "invalid", () => { calls++; return () => ({}); });
    await expect(runtime()).rejects.toThrow("NATIVE_UNAVAILABLE");
    const unavailable = nativeRuntime(async () => { throw new Error("unavailable"); },
      "", () => "", () => { calls++; return () => ({}); });
    await expect(unavailable()).rejects.toThrow("NATIVE_SIGNATURE_REQUIRED");
    expect(calls).toBe(0);
  });
});
