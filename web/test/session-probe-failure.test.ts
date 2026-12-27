import { describe, expect, it, vi } from "vitest";
import { queryClient } from "../src/lib/query-client";
import { fetchSessionOrNull } from "../src/hooks/use-session";
import { isReadDenied } from "../src/lib/read-failure";

const getSession = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api-client", () => ({ getSession }));

describe("session check", () => {
  it("never caches a temporary failure as a signed-out state", async () => {
    for (const error of [new Error("offline"), { response: { status: 503 } }, { status: 403 }]) {
      getSession.mockRejectedValueOnce(error);
      await expect(fetchSessionOrNull()).rejects.toBe(error);
    }
    expect(isReadDenied({ response: { status: 503 } })).toBe(false);
    expect(isReadDenied({ response: { status: 403 } })).toBe(true);
  });

  it("does not keep showing old data while retrying a permission refusal", () => {
    const retry = queryClient.getDefaultOptions().queries?.retry;
    if (typeof retry !== "function") throw new Error("Missing query retry policy");
    const error = (status: number) => Object.assign(new Error(), { response: { status } });
    expect(retry(0, error(401))).toBe(false);
    expect(retry(0, error(403))).toBe(false);
    expect(retry(0, error(503))).toBe(true);
    expect(retry(1, error(503))).toBe(false);
  });

  it("distinguishes a modern anonymous probe and the legacy response", async () => {
    getSession.mockResolvedValueOnce(null).mockRejectedValueOnce({ response: { status: 401 } });
    await expect(fetchSessionOrNull()).resolves.toBeNull();
    await expect(fetchSessionOrNull()).resolves.toBeNull();
    expect(isReadDenied({ status: 401 })).toBe(true);
  });
});
