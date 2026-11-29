import { createHash } from "node:crypto";
import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";

import { describe, expect, it, vi } from "vitest";

import { createApp } from "../../src/api/app.js";
import { createConnectHandoffSigner } from "../../src/api/lib/connect-handoff-signature.js";

/**
 * A SUBSCRIPTION OF TWO PARTS LEAVES THE CABINET WITH ONE LINK, AND THE CONNECT
 * HANDOFF SIGNATURE IS OVER THAT LINK.
 *
 * The panel sends the first Remnawave profile's link as `url` and, beside it,
 * `mergedLinkToken`. Both routes that hand subscriptions to the SPA —
 * `GET /subscriptions/all` and `GET /subscription` — put the cabinet's
 * `/sub/m/<token>` in its place (`src/lib/merged-subscription-link.ts`), and
 * the list signs what it rewrote: the connect screen puts that url and that
 * signature into the `/connect/open` address, and the verify route must say yes
 * to the pair.
 *
 * Through the real `createApp`, socket-free, for the reasons
 * `subscriptions-all-connect-signature.test.ts` gives.
 */

const SECRET = "shared-secret-of-this-installation-0123456789";
const TOKEN = "Zk3_q-7XbT0aYw9LmN2pQr5sUv8xC1dE";
const FIRST = "https://sub.example.test/s/AbC123";
const PLAIN = "https://sub.example.test/s/XyZ789";
const MERGED = `https://cabinet.example.test/sub/m/${TOKEN}`;

type Row = Record<string, unknown>;

const TWO_PARTS: Row = {
  id: "sub-two",
  status: "ACTIVE",
  userRemnaId: "7d6f0c0e-2f0b-4a55-9a1e-0b6f0c7a9d11",
  url: FIRST,
  configUrl: FIRST,
  mergedLinkToken: TOKEN,
  expiresAt: null,
  plan: null,
};
const ONE_PART: Row = { id: "sub-one", status: "ACTIVE", url: PLAIN, configUrl: PLAIN, expiresAt: null, plan: null };

function digestOf(url: string): string {
  return createHash("sha256").update(url, "utf8").digest("base64url");
}

function build(input: { domain?: string; rows?: Row[] } = {}) {
  const rows = input.rows ?? [TWO_PARTS, ONE_PART];
  const getAll = vi.fn(async () => ({ subscriptions: rows.map((row) => ({ ...row })) }));
  const getActive = vi.fn(async () => ({ ...rows[0] }));
  return createApp({
    adminClient: { subscription: { getAll, getActive } } as never,
    sessionStore: {
      get: async (id: string) =>
        id === "live-session"
          ? { telegramId: "4242", userId: 7, name: "subscriber", role: "user", createdAt: 0 }
          : null,
      refresh: async () => undefined,
    } as never,
    webSessionStore: null,
    config: {
      NODE_ENV: "test",
      REIWA_BOT_INTERNAL_URL: "http://127.0.0.1:1",
      REZEIS_INTERNAL_SHARED_SECRET: SECRET,
      ...(input.domain === undefined ? {} : { REIWA_DOMAIN: input.domain }),
    } as never,
  });
}

/** One request through the whole app pipeline, with no port bound. */
function drive(
  app: ReturnType<typeof createApp>,
  input: { method: "GET" | "POST"; url: string; body?: string; cookie?: string },
): Promise<{ status: number; json: unknown }> {
  const socket = new Socket();
  Object.defineProperty(socket, "remoteAddress", { value: "127.0.0.1", configurable: true });
  const request = new IncomingMessage(socket);
  request.method = input.method;
  request.url = input.url;
  request.headers = {
    // NOT the configured public address: the link must never be built on it.
    host: "127.0.0.1",
    origin: "http://127.0.0.1",
    ...(input.cookie === undefined ? {} : { cookie: input.cookie }),
    ...(input.body === undefined
      ? {}
      : { "content-type": "application/json", "content-length": String(Buffer.byteLength(input.body)) }),
  };
  const response = new ServerResponse(request);

  const chunks: string[] = [];
  const settled = new Promise<{ status: number; json: unknown }>((resolve) => {
    (response as unknown as { write: unknown }).write = (chunk: unknown): boolean => {
      if (chunk !== undefined && chunk !== null) chunks.push(String(chunk));
      return true;
    };
    (response as unknown as { end: unknown }).end = (chunk?: unknown): ServerResponse => {
      if (typeof chunk === "string" || Buffer.isBuffer(chunk)) chunks.push(String(chunk));
      const raw = chunks.join("");
      resolve({ status: response.statusCode, json: raw.length > 0 ? JSON.parse(raw) : undefined });
      return response;
    };
  });

  (app as unknown as (a: IncomingMessage, b: ServerResponse) => void)(request, response);
  if (input.body !== undefined) request.push(input.body);
  request.push(null);
  return settled;
}

async function listFor(app: ReturnType<typeof createApp>): Promise<Row[]> {
  const reply = await drive(app, { method: "GET", url: "/api/v1/subscriptions/all", cookie: "reiwa_session=live-session" });
  expect(reply.status).toBe(200);
  return (reply.json as { subscriptions: Row[] }).subscriptions;
}

async function verify(app: ReturnType<typeof createApp>, url: string, signature: unknown): Promise<unknown> {
  const reply = await drive(app, {
    method: "POST",
    url: "/api/v1/connect/handoff/verify",
    body: JSON.stringify({ digest: digestOf(url), signature }),
  });
  expect(reply.status).toBe(200);
  return reply.json;
}

describe("with a public address: a subscription of two parts carries the cabinet's merged link", () => {
  it("GET /subscriptions/all puts it in `url` and `configUrl`, and signs IT", async () => {
    const app = build({ domain: "cabinet.example.test" });
    const [two, one] = await listFor(app);
    const signer = createConnectHandoffSigner(SECRET);

    expect(two).toEqual({ ...TWO_PARTS, url: MERGED, configUrl: MERGED, connectSignature: signer.sign(MERGED) });
    // What the panel addresses the subscription by is not derived from the link.
    expect(two?.["id"]).toBe("sub-two");
    expect(two?.["userRemnaId"]).toBe(TWO_PARTS["userRemnaId"]);
    // The first profile's own link is nowhere in what the browser gets.
    expect(JSON.stringify(two)).not.toContain(FIRST);
    // A subscription of one part is exactly what it was before any of this.
    expect(one).toEqual({ ...ONE_PART, connectSignature: signer.sign(PLAIN) });
  });

  it("the verify route says yes to the merged link, and no to the first profile's under that signature", async () => {
    const app = build({ domain: "cabinet.example.test" });
    const [two] = await listFor(app);

    expect(await verify(app, MERGED, two?.["connectSignature"])).toEqual({ valid: true });
    expect(await verify(app, FIRST, two?.["connectSignature"])).toEqual({ valid: false });
  });

  it("GET /subscription rewrites the single subscription the same way", async () => {
    const app = build({ domain: "cabinet.example.test" });
    const reply = await drive(app, { method: "GET", url: "/api/v1/subscription", cookie: "reiwa_session=live-session" });

    expect(reply.status).toBe(200);
    // No signature here, as before: only the list is read by the connect screen.
    expect(reply.json).toEqual({ ...TWO_PARTS, url: MERGED, configUrl: MERGED });
  });

  it("a malformed token is ignored: the panel's link stays, and the token is not passed on", async () => {
    const app = build({
      domain: "cabinet.example.test",
      rows: [{ ...TWO_PARTS, mergedLinkToken: "../../api/v1/health" }, { ...TWO_PARTS, id: "sub-short", mergedLinkToken: "short" }],
    });
    const rows = await listFor(app);
    const signer = createConnectHandoffSigner(SECRET);
    const { mergedLinkToken: _token, ...panelRow } = TWO_PARTS;

    expect(rows[0]).toEqual({ ...panelRow, connectSignature: signer.sign(FIRST) });
    expect(rows[1]).toEqual({ ...panelRow, id: "sub-short", connectSignature: signer.sign(FIRST) });
  });
});

describe("without a public address the list still works, on the first profile's link", () => {
  it("keeps the panel's `url`, signs that, and does not build a link on the request's Host", async () => {
    const app = build();
    const [two, one] = await listFor(app);
    const signer = createConnectHandoffSigner(SECRET);
    const { mergedLinkToken: _token, ...panelRow } = TWO_PARTS;

    // No token either: to the SPA it would mean "this url is the merged link".
    expect(two).toEqual({ ...panelRow, connectSignature: signer.sign(FIRST) });
    expect(one).toEqual({ ...ONE_PART, connectSignature: signer.sign(PLAIN) });
    expect(JSON.stringify([two, one])).not.toContain("/sub/m/");
    expect(await verify(app, FIRST, two?.["connectSignature"])).toEqual({ valid: true });
  });

  it("GET /subscription answers the panel's subscription without the token", async () => {
    const app = build();
    const reply = await drive(app, { method: "GET", url: "/api/v1/subscription", cookie: "reiwa_session=live-session" });
    const { mergedLinkToken: _token, ...panelRow } = TWO_PARTS;

    expect(reply.status).toBe(200);
    expect(reply.json).toEqual(panelRow);
  });
});
