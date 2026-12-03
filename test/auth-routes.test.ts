/**
 * Unit tests for auth route handlers (task 6.8)
 *
 * Tests the following endpoints:
 * - POST /api/v1/auth/register
 * - POST /api/v1/auth/login
 * - POST /api/v1/auth/logout
 * - POST /api/v1/auth/recover
 * - GET /api/v1/auth/status
 * - POST /api/v1/auth/change-password
 */

import { describe, it, vi, afterEach } from "vitest";
import assert from "node:assert/strict";
import express, { type Request, type Response, type NextFunction } from "express";
import cookieParser from "cookie-parser";
import http from "node:http";

import { UpstreamError } from "../src/core/errors/upstream-error.js";
import {
  PolicyCache,
  setPolicyCache,
} from "../src/infrastructure/admin-client/policy-cache.js";
import type { PlatformPolicyShape } from "../src/infrastructure/admin-client/namespaces/system.js";

// ── Mock Dependencies ───────────────────────────────────────────────────────

/**
 * The admin client, in the NAMESPACED shape `src/api/routes/auth.ts` calls.
 *
 * It used to be flat — `webAuthRegister`, `getRegistrationToggle` and so on —
 * the shape the client had before it was split into namespaces. The routes
 * moved and this fake did not, and nothing noticed, because this whole file
 * was collected by vitest and executed by nobody (it was written for
 * `node:test`). Every route answered 500 the moment it was finally run.
 */
function createMockAdminClient() {
  return {
    webAuth: {
      register: vi.fn(async () => ({
        userId: "user-123",
        webAccountId: "wa-456",
      })),
      login: vi.fn(async () => ({
        userId: "user-123",
        requiresPasswordChange: false,
        telegramLinked: true,
        emailVerified: false,
      })),
      recover: vi.fn(async () => ({
        method: "telegram" as const,
        challengeId: "challenge-789",
      })),
      // What `/auth/recover` calls now. `method` is the panel's own business:
      // the route answers every visitor the same.
      requestPasswordReset: vi.fn(async () => ({
        method: "telegram" as const,
        resetLinks: true as const,
      })),
      changePassword: vi.fn(async () => ({
        success: true,
      })),
      // The fresh session check `/auth/change-password` asks first
      // (`fresh-session-check.ts`): nothing was ever revoked here.
      sessionsState: vi.fn(async () => ({
        sessionsRevokedAt: null,
        now: new Date().toISOString(),
      })),
    },
    system: {
      getRegistrationToggle: vi.fn(async () => ({
        enabled: true,
      })),
    },
  };
}

/**
 * Creates a mock Redis that always allows requests through rate limiting.
 * Returns a minimal ioredis-compatible interface.
 */
function createMockRedis() {
  const store = new Map<string, string>();
  return {
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    set: vi.fn(async (key: string, value: string, ..._args: unknown[]) => {
      store.set(key, value);
      return "OK";
    }),
    incr: vi.fn(async (key: string) => {
      const current = parseInt(store.get(key) ?? "0", 10);
      const next = current + 1;
      store.set(key, String(next));
      return next;
    }),
    expire: vi.fn(async () => 1),
    // The rate limiter counts through a Lua script, so the fake has to answer
    // the way that script does: `[newCount, ttl]`, both integers. It OBEYS the
    // key and window it is handed rather than answering from its own state —
    // a middleware that counted under the wrong key would otherwise be
    // invisible here. Without this the limiter threw, every route answered
    // 503, and 23 of these tests failed on a defect that was in the fake.
    eval: vi.fn(
      async (_script: string, _numKeys: number, key: string, windowSeconds: number) => {
        const next = Number.parseInt(store.get(key) ?? '0', 10) + 1;
        store.set(key, String(next));
        return [next, windowSeconds];
      },
    ),
    ttl: vi.fn(async () => 900),
    del: vi.fn(async (key: string) => { store.delete(key); return 1; }),
    pipeline: vi.fn(() => ({
      set: vi.fn(() => ({})),
      exec: vi.fn(async () => []),
    })),
  };
}

function createMockWebSessionStore(mockRedis?: ReturnType<typeof createMockRedis>) {
  const redis = mockRedis ?? createMockRedis();
  return {
    create: vi.fn(async (data: { userId: string }) => {
      return `session-${Date.now()}`;
    }),
    get: vi.fn(async () => null),
    destroy: vi.fn(async () => {}),
    touch: vi.fn(async () => {}),
    getRedis: vi.fn(() => redis),
    connect: vi.fn(async () => {}),
    disconnect: vi.fn(async () => {}),
  };
}

// ── Test Helpers ────────────────────────────────────────────────────────────

async function request(
  app: express.Express,
  options: {
    method: string;
    path: string;
    body?: unknown;
    headers?: Record<string, string>;
  },
): Promise<{ status: number; body: Record<string, unknown>; headers: http.IncomingHttpHeaders }> {
  const server = http.createServer(app);

  return new Promise((resolve, reject) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address() as { port: number };
      const bodyStr = options.body ? JSON.stringify(options.body) : undefined;

      const req = http.request(
        {
          hostname: "127.0.0.1",
          port: addr.port,
          path: options.path,
          method: options.method,
          headers: {
            "content-type": "application/json",
            ...(bodyStr ? { "content-length": Buffer.byteLength(bodyStr).toString() } : {}),
            ...options.headers,
          },
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (chunk) => chunks.push(chunk));
          res.on("end", () => {
            const raw = Buffer.concat(chunks).toString();
            let body: Record<string, unknown> = {};
            try { body = JSON.parse(raw); } catch { body = { raw }; }
            server.close();
            resolve({ status: res.statusCode ?? 500, body, headers: res.headers });
          });
        },
      );

      req.on("error", (err) => { server.close(); reject(err); });
      if (bodyStr) req.write(bodyStr);
      req.end();
    });
  });
}

function createTestApp(overrides?: {
  adminClient?: ReturnType<typeof createMockAdminClient> | null;
  webSessionStore?: ReturnType<typeof createMockWebSessionStore> | null;
  authenticated?: boolean;
}) {
  const mockRedis = createMockRedis();
  const adminClient = overrides?.adminClient ?? createMockAdminClient();
  const webSessionStore = overrides?.webSessionStore ?? createMockWebSessionStore(mockRedis);

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.set("trust proxy", 1);

  // Attach web session helpers (mimicking the web session middleware)
  app.use((req: Request, _res: Response, next: NextFunction) => {
    if (overrides?.authenticated) {
      req.webSession = { userId: "user-123", createdAt: Date.now(), ip: "127.0.0.1", lastActivity: Date.now() };
      req.webSessionId = "session-123";
    } else {
      req.webSession = null;
      req.webSessionId = null;
    }
    req.context = "web";
    req.createWebSession = async (userId: string) => {
      return webSessionStore!.create({ userId });
    };
    req.destroyWebSession = async () => {
      req.webSession = null;
      req.webSessionId = null;
    };
    next();
  });

  return { app, adminClient, webSessionStore, mockRedis };
}

async function buildApp(overrides?: Parameters<typeof createTestApp>[0] & { noAdminClient?: boolean }) {
  const { app, adminClient, webSessionStore } = createTestApp(overrides);
  const { createAuthRouter } = await import("../src/api/routes/auth.js");
  app.use("/api/v1", createAuthRouter({
    adminClient: overrides?.noAdminClient ? null : adminClient as any,
    sessionStore: null,
    webSessionStore: webSessionStore as any,
    config: { NODE_ENV: "test" } as any,
  }));
  return { app, adminClient, webSessionStore };
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe("POST /api/v1/auth/register", () => {
  it("validates request body — rejects missing fields", async () => {
    const { app } = await buildApp();
    const res = await request(app, {
      method: "POST",
      path: "/api/v1/auth/register",
      body: {},
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.message, "Validation failed");
  });

  it("validates username format — rejects invalid characters", async () => {
    const { app } = await buildApp();
    const res = await request(app, {
      method: "POST",
      path: "/api/v1/auth/register",
      body: { username: "user@name!", passwordHash: "a".repeat(64) },
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.message, "Validation failed");
  });

  it("validates username length — rejects too short", async () => {
    const { app } = await buildApp();
    const res = await request(app, {
      method: "POST",
      path: "/api/v1/auth/register",
      body: { username: "ab", passwordHash: "a".repeat(64) },
    });
    assert.equal(res.status, 400);
  });

  it("validates passwordHash — rejects non-hex", async () => {
    const { app } = await buildApp();
    const res = await request(app, {
      method: "POST",
      path: "/api/v1/auth/register",
      body: { username: "validuser", passwordHash: "g".repeat(64) },
    });
    assert.equal(res.status, 400);
  });

  it("succeeds with valid input and creates session", async () => {
    const { app, adminClient } = await buildApp();
    const res = await request(app, {
      method: "POST",
      path: "/api/v1/auth/register",
      body: { username: "validuser", passwordHash: "a1b2c3d4".repeat(8) },
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.redirectUrl, "/dashboard");
    assert.equal(adminClient.webAuth.register.mock.calls.length, 1);
  });

  it("returns 503 when adminClient is null", async () => {
    const { app } = await buildApp({ noAdminClient: true });
    const res = await request(app, {
      method: "POST",
      path: "/api/v1/auth/register",
      body: { username: "validuser", passwordHash: "a1b2c3d4".repeat(8) },
    });
    assert.equal(res.status, 503);
  });
});

/** The panel's policy, with its e-mail switch however a case needs it. */
function policySaying(emailRegistration?: boolean): PlatformPolicyShape {
  return {
    accessMode: "PUBLIC",
    rulesRequired: false,
    rulesLink: null,
    channelRequired: false,
    channelLink: null,
    defaultCurrency: "USD",
    ...(emailRegistration === undefined ? {} : { emailRegistration }),
  };
}

/**
 * Registration with the panel's `emailRegistration` switch
 * (`PlatformPolicyShape.emailRegistration`).
 *
 * With it on, the sign-up is login + e-mail + password: the form asks all
 * three, and the handler refuses a body missing either identifier. With it off,
 * or on a panel that never sends the field, the e-mail changes nothing: the
 * login stays the one requirement.
 */
describe("POST /api/v1/auth/register — the panel's e-mail switch", () => {
  const HASH = "a1b2c3d4".repeat(8);

  afterEach(() => setPolicyCache(null));

  const panel = (emailRegistration?: boolean) =>
    setPolicyCache(new PolicyCache(async () => policySaying(emailRegistration)));

  function registrationCall(adminClient: ReturnType<typeof createMockAdminClient>) {
    const calls = adminClient.webAuth.register.mock.calls as unknown[][];
    return calls[0] as [string, string, Record<string, unknown>] | undefined;
  }

  it("refuses a body without the e-mail while the switch is on", async () => {
    panel(true);
    const { app, adminClient } = await buildApp();
    const res = await request(app, {
      method: "POST",
      path: "/api/v1/auth/register",
      body: { username: "validuser", passwordHash: HASH },
    });

    assert.equal(res.status, 400);
    assert.equal(res.body.message, "Validation failed");
    const errors = res.body.errors as Array<{ field?: string }>;
    assert.equal(errors?.[0]?.field, "email");
    assert.equal(adminClient.webAuth.register.mock.calls.length, 0);
  });

  it("sends both the login and the e-mail when the form asked for both", async () => {
    panel(true);
    const { app, adminClient } = await buildApp();
    const res = await request(app, {
      method: "POST",
      path: "/api/v1/auth/register",
      body: { username: "validuser", email: "  User@Example.com ", passwordHash: HASH },
    });

    assert.equal(res.status, 200);
    const call = registrationCall(adminClient);
    assert.equal(call?.[0], "validuser");
    assert.equal(call?.[2].email, "User@Example.com");
  });

  it("registers a login with an e-mail through the old contract when the switch is off", async () => {
    panel(undefined);
    const { app, adminClient } = await buildApp();
    const res = await request(app, {
      method: "POST",
      path: "/api/v1/auth/register",
      body: { username: "validuser", passwordHash: HASH },
    });

    assert.equal(res.status, 200);
    const call = registrationCall(adminClient);
    assert.equal(call?.[0], "validuser");
    assert.equal(call?.[2].email, undefined);
  });

  it("refuses an address-only body in every mode — the login is required", async () => {
    panel(undefined);
    const { app, adminClient } = await buildApp();
    const res = await request(app, {
      method: "POST",
      path: "/api/v1/auth/register",
      body: { email: "user@example.com", passwordHash: HASH },
    });

    assert.equal(res.status, 400);
    assert.equal(res.body.message, "Validation failed");
    const errors = res.body.errors as Array<{ field?: string; message?: string }>;
    assert.equal(errors?.[0]?.field, "username");
    assert.equal(adminClient.webAuth.register.mock.calls.length, 0);
  });

  it("refuses a body with neither identifier, whatever the switch says", async () => {
    panel(true);
    const { app, adminClient } = await buildApp();
    const res = await request(app, {
      method: "POST",
      path: "/api/v1/auth/register",
      body: { passwordHash: HASH },
    });

    assert.equal(res.status, 400);
    assert.equal(res.body.message, "Validation failed");
    assert.equal(adminClient.webAuth.register.mock.calls.length, 0);
  });

  it("refuses an address that is not one, even with a login beside it", async () => {
    panel(true);
    const { app, adminClient } = await buildApp();
    const res = await request(app, {
      method: "POST",
      path: "/api/v1/auth/register",
      body: { username: "validuser", email: "not-an-address", passwordHash: HASH },
    });

    assert.equal(res.status, 400);
    const errors = res.body.errors as Array<{ field?: string }>;
    assert.equal(errors?.[0]?.field, "email");
    assert.equal(adminClient.webAuth.register.mock.calls.length, 0);
  });
});

describe("POST /api/v1/auth/login", () => {
  it("validates request body — rejects empty username", async () => {
    const { app } = await buildApp();
    const res = await request(app, {
      method: "POST",
      path: "/api/v1/auth/login",
      body: { username: "", passwordHash: "abc123" },
    });
    assert.equal(res.status, 400);
  });

  it("returns generic error on invalid credentials", async () => {
    const adminClient = createMockAdminClient();
    adminClient.webAuth.login = vi.fn(async () => {
      throw new Error("AdminClient: POST /api/internal/web-auth/login → 401: Invalid credentials");
    });
    const { app } = await buildApp({ adminClient });
    const res = await request(app, {
      method: "POST",
      path: "/api/v1/auth/login",
      body: { username: "testuser", passwordHash: "a1b2c3d4".repeat(8) },
    });
    assert.equal(res.status, 401);
    assert.equal(res.body.message, "Invalid username or password");
  });

  it("succeeds and returns redirect to dashboard", async () => {
    const { app } = await buildApp();
    const res = await request(app, {
      method: "POST",
      path: "/api/v1/auth/login",
      body: { username: "testuser", passwordHash: "a1b2c3d4".repeat(8) },
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.redirectUrl, "/dashboard");
    assert.equal(res.body.requiresPasswordChange, false);
  });

  it("redirects to change-password when requiresPasswordChange is true", async () => {
    const adminClient = createMockAdminClient();
    adminClient.webAuth.login = vi.fn(async () => ({
      userId: "user-123",
      requiresPasswordChange: true,
      telegramLinked: false,
      emailVerified: false,
    }));
    const { app } = await buildApp({ adminClient });
    const res = await request(app, {
      method: "POST",
      path: "/api/v1/auth/login",
      body: { username: "testuser", passwordHash: "a1b2c3d4".repeat(8) },
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.redirectUrl, "/change-password");
    assert.equal(res.body.requiresPasswordChange, true);
    // Suppression flags are activated during successful authentication
    assert.equal(res.body.suppressErrors, true);
    assert.equal(res.body.suppressPasswordChangeRedirect, true);
  });

  it("returns generic error when adminClient is null", async () => {
    const { app } = await buildApp({ noAdminClient: true });
    const res = await request(app, {
      method: "POST",
      path: "/api/v1/auth/login",
      body: { username: "testuser", passwordHash: "a1b2c3d4".repeat(8) },
    });
    assert.equal(res.status, 401);
    assert.equal(res.body.message, "Invalid username or password");
  });
});

describe("POST /api/v1/auth/logout", () => {
  it("destroys session and returns success", async () => {
    const { app } = await buildApp();
    const res = await request(app, {
      method: "POST",
      path: "/api/v1/auth/logout",
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
  });
});

describe("POST /api/v1/auth/recover", () => {
  it("validates request body — rejects empty username", async () => {
    const { app } = await buildApp();
    const res = await request(app, {
      method: "POST",
      path: "/api/v1/auth/recover",
      body: { username: "" },
    });
    assert.equal(res.status, 400);
  });

  it("answers the same accepted message whatever the panel said about the account", async () => {
    const { app } = await buildApp();
    const res = await request(app, {
      method: "POST",
      path: "/api/v1/auth/recover",
      body: { username: "testuser" },
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.status, "accepted");
    assert.equal(res.body.method, undefined);
    assert.ok(typeof res.body.message === "string");
  });

  it("returns 503 when adminClient is null", async () => {
    const { app } = await buildApp({ noAdminClient: true });
    const res = await request(app, {
      method: "POST",
      path: "/api/v1/auth/recover",
      body: { username: "testuser" },
    });
    assert.equal(res.status, 503);
  });
});

describe("GET /api/v1/auth/status", () => {
  it("returns unauthenticated status when no session", async () => {
    const { app } = await buildApp();
    const res = await request(app, {
      method: "GET",
      path: "/api/v1/auth/status",
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.isAuthenticated, false);
    assert.equal(res.body.isRegistrationEnabled, true);
    assert.equal(res.body.context, "web");
  });

  it("returns authenticated status when session exists", async () => {
    const { app } = await buildApp({ authenticated: true });
    const res = await request(app, {
      method: "GET",
      path: "/api/v1/auth/status",
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.isAuthenticated, true);
  });

  it("returns registration disabled when toggle is off", async () => {
    const adminClient = createMockAdminClient();
    adminClient.system.getRegistrationToggle = vi.fn(async () => ({ enabled: false }));
    const { app } = await buildApp({ adminClient });
    const res = await request(app, {
      method: "GET",
      path: "/api/v1/auth/status",
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.isRegistrationEnabled, false);
  });

  it("defaults registration to disabled when adminClient is null", async () => {
    const { app } = await buildApp({ noAdminClient: true });
    const res = await request(app, {
      method: "GET",
      path: "/api/v1/auth/status",
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.isRegistrationEnabled, false);
  });
});

describe("POST /api/v1/auth/change-password", () => {
  it("rejects unauthenticated requests", async () => {
    const { app } = await buildApp();
    const res = await request(app, {
      method: "POST",
      path: "/api/v1/auth/change-password",
      body: {
        currentPasswordHash: "a".repeat(64),
        newPasswordHash: "b".repeat(64),
      },
    });
    assert.equal(res.status, 401);
  });

  it("validates request body — rejects invalid hash format", async () => {
    const { app } = await buildApp({ authenticated: true });
    const res = await request(app, {
      method: "POST",
      path: "/api/v1/auth/change-password",
      body: {
        currentPasswordHash: "too-short",
        newPasswordHash: "also-short",
      },
    });
    assert.equal(res.status, 400);
  });

  it("succeeds with valid input when authenticated", async () => {
    const { app, adminClient } = await buildApp({ authenticated: true });
    const res = await request(app, {
      method: "POST",
      path: "/api/v1/auth/change-password",
      body: {
        currentPasswordHash: "a".repeat(64),
        newPasswordHash: "b".repeat(64),
      },
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.redirectUrl, "/dashboard");
    assert.equal(adminClient.webAuth.changePassword.mock.calls.length, 1);
  });

  /**
   * The panel's refusals of this call, as its `AdminSafeExceptionFilter` writes
   * them — produced by running the filter (`$SW/pair/a1-work/filter-body.cjs`),
   * the same on Rezeis Admin 0.9.7.70 and 0.9.7.71. Every one carries this
   * call's path, which contains the word "password"; the route used to read
   * that word as a wrong current password.
   */
  const CHANGE_PASSWORD_PATH = "/api/internal/web-auth/change-password";
  function panelRefusal(status: number, fields: Record<string, unknown>): UpstreamError {
    return new UpstreamError(
      "POST",
      CHANGE_PASSWORD_PATH,
      status,
      JSON.stringify({
        timestamp: "2026-09-26T12:00:00.000Z",
        path: CHANGE_PASSWORD_PATH,
        requestId: "req-a1-1",
        statusCode: status,
        ...fields,
      }),
    );
  }

  async function changeRefusedWith(error: UpstreamError) {
    const { app, adminClient } = await buildApp({ authenticated: true });
    adminClient.webAuth.changePassword.mockRejectedValueOnce(error);
    return request(app, {
      method: "POST",
      path: "/api/v1/auth/change-password",
      body: { currentPasswordHash: "a".repeat(64), newPasswordHash: "b".repeat(64) },
    });
  }

  it("answers the panel's 401 as a wrong current password (its sentence is scrubbed to «Request failed»)", async () => {
    const res = await changeRefusedWith(
      panelRefusal(401, { message: "Request failed", errorCode: "UNAUTHORIZED", error: "Unauthorized" }),
    );

    assert.equal(res.status, 401);
    assert.equal(res.body.code, "CURRENT_PASSWORD_INCORRECT");
  });

  for (const [name, status, fields] of [
    ["a missing web account (404)", 404, { message: "Web account not found", errorCode: "NOT_FOUND", error: "Not Found" }],
    [
      "a panel fault (500)",
      500,
      { message: "Internal server error", errorCode: "INTERNAL_SERVER_ERROR", error: "Internal Server Error" },
    ],
  ] as const) {
    it(`does not call ${name} a wrong current password`, async () => {
      const res = await changeRefusedWith(panelRefusal(status, fields));

      assert.equal(res.status, 500);
      assert.notEqual(res.body.code, "CURRENT_PASSWORD_INCORRECT");
      assert.deepEqual(res.body, { message: "Internal server error" });
    });
  }
});
