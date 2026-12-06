import express from "express";
import http from "node:http";
import { describe, expect, it, vi } from "vitest";

import { createPlansRouter } from "../../src/api/routes/plans.js";

/**
 * The catalogue the guest page `/tariffs` reads (D4): `GET /api/v1/plans`
 * without a session asks the panel for the ANONYMOUS catalogue — no identity
 * at all — so the panel prices it for nobody: no personal or one-time
 * discount, only plans open to everyone (rezeis-admin
 * `PlanCatalogService.getCatalogPlans` with no `userId`). A cookie that names
 * no live session, or a header that tries to name a user, changes nothing.
 */

function makeApp(getPublicPlans: (identity: unknown) => Promise<unknown>) {
  const app = express();
  app.use(
    "/api/v1",
    createPlansRouter({
      adminClient: { catalog: { getPublicPlans } } as never,
      sessionStore: null,
      config: {} as never,
    }),
  );
  return app;
}

async function get(app: express.Express, headers: Record<string, string> = {}) {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/v1/plans`, { headers });
    return { status: response.status, body: (await response.json()) as unknown };
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

const PLAN = {
  id: "plan-1",
  name: "Стандарт",
  durations: [{ days: 30, prices: [{ currency: "RUB", price: "199" }] }],
  internalSquads: ["squad"],
  externalSquad: "ext",
};

describe("GET /api/v1/plans for a guest", () => {
  it("asks the panel with no identity, and answers with the catalogue minus the internal fields", async () => {
    const getPublicPlans = vi.fn(async () => [PLAN]);
    const response = await get(makeApp(getPublicPlans));

    expect(response.status).toBe(200);
    expect(getPublicPlans).toHaveBeenCalledTimes(1);
    expect(getPublicPlans).toHaveBeenCalledWith(undefined);
    expect(response.body).toEqual([
      { id: "plan-1", name: "Стандарт", durations: [{ days: 30, prices: [{ currency: "RUB", price: "199" }] }] },
    ]);
  });

  it("a stale cookie or a header naming a user does not make it a user's catalogue", async () => {
    const getPublicPlans = vi.fn(async () => [PLAN]);
    await get(makeApp(getPublicPlans), {
      cookie: "reiwa_web_session=not-a-live-session",
      "x-user-id": "someone-else",
      "x-telegram-id": "12345",
    });
    expect(getPublicPlans).toHaveBeenCalledWith(undefined);
  });
});
