import { Router, Request, RequestHandler, Response } from "express";
import { z } from "zod";
import { createHash, randomBytes } from "node:crypto";
import type { AdminClient } from "../../lib/admin-client.js";
import type { SessionStore } from "../../lib/session-store.js";
import type { WebSessionStore } from "../../infrastructure/redis/session.js";
import { resolveReiwaPublicUrl, type ReiwaConfig } from "../../config.js";
import { diagnoseTelegramInitData, parseUnverifiedTelegramInitData, validateTelegramInitData, validateTelegramWidget } from "../../lib/telegram-auth.js";
import { LEGAL_DOCUMENT_KEYS } from "../../infrastructure/admin-client/namespaces/legal-documents.js";
import type { WebFirstPasswordResult } from "../../infrastructure/admin-client/namespaces/web-auth.js";
import { getPolicyCache } from "../../infrastructure/admin-client/policy-cache.js";
import { requireMode } from "../middleware/access-mode.js";
import { createAccountRateLimiter, createRedisRateLimiter } from "../middleware/rate-limit.js";
import { createTelegramLaunchLimiter } from "../middleware/telegram-launch-limits.js";
import {
  NOOP_PANEL_CAPABILITIES,
  PANEL_CAPABILITY,
  RedisPanelCapabilities,
} from "../../infrastructure/config-versions/panel-capabilities.js";
import { createSessionMiddleware } from "../middleware/session.js";
import { createAuthBruteForceDetection } from "../middleware/brute-force-detection.js";
import { createFreshSessionCheck } from "../middleware/fresh-session-check.js";
import { getRequestLogger } from "../middleware/logger-accessor.js";
import { clearAdCodeCookie, readAdCodeCookie } from "../middleware/ad-capture.js";
import {
  describeUpstreamError,
  isUpstreamStatus,
  readUpstreamCode,
} from "../lib/upstream-error.js";
import type { AuthRequest } from "../middleware/session.js";
import {
  LOGIN_MAX_LENGTH,
  LOGIN_MIN_LENGTH,
  LOGIN_PATTERN,
  loginProblem,
} from "../lib/credential-policy.js";

/** Ceiling on the advertising attribution call made during registration. */
const AD_ATTRIBUTION_TIMEOUT_MS = 2_000;

/**
 * Binds a freshly created account to the advertising placement the browser
 * arrived from, using the code parked by the capture middleware.
 *
 * Shared by every path that creates an account, and by the bot's magic-link
 * sign-in into an account the bot created (rezeis attributes only a new one).
 * The password form was the only one wired up, so a visitor who clicked an ad
 * and then signed up with the Google / Yandex / Telegram button counted as an
 * open and never as a registration — half the funnel, silently missing.
 *
 * The cookie is cleared only once rezeis confirms, so a restart or a
 * reiwa-ahead-of-rezeis deploy leaves something to retry from. Never throws:
 * the account already exists and the session is already issued.
 */
async function claimAdAttribution(
  req: Request,
  res: Response,
  adminClient: AdminClient,
  userId: string,
): Promise<void> {
  const adCode = readAdCodeCookie(req);
  if (adCode === null) {
    return;
  }
  const ingest = adminClient.advertising
    .recordClick({
      code: adCode,
      userId,
      surface: "WEB",
      isNewUser: true,
      attributeOnly: true,
    })
    .then(() => true)
    .catch((err: unknown) => {
      getRequestLogger(req).warn(
        { err: describeUpstreamError(err).message, adCode },
        "ad attribution failed",
      );
      return false;
    });
  let timer: NodeJS.Timeout | undefined;
  const attributed = await Promise.race([
    ingest,
    new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), AD_ATTRIBUTION_TIMEOUT_MS);
    }),
  ]);
  if (timer !== undefined) {
    clearTimeout(timer);
  }
  if (attributed) {
    clearAdCodeCookie(res);
  } else {
    getRequestLogger(req).warn({ adCode }, "ad attribution unconfirmed; cookie kept for retry");
  }
}

// ── Zod Schemas ─────────────────────────────────────────────────────────────

const utmSchema = z
  .object({
    source: z.string().max(128).optional(),
    medium: z.string().max(128).optional(),
    campaign: z.string().max(128).optional(),
    content: z.string().max(128).optional(),
    term: z.string().max(128).optional(),
    raw: z.string().max(512).optional(),
  })
  .optional();

/**
 * A login: the identifier the panel's register has always taken — 3–64
 * characters of `A-Za-z0-9._-` (`login-policy.util.ts` in the panel). The
 * numbers live in `../lib/credential-policy.ts` so the four places that accept
 * a login cannot drift apart again.
 */
const registerLoginSchema = z
  .string()
  .min(LOGIN_MIN_LENGTH, `Username must be at least ${LOGIN_MIN_LENGTH} characters`)
  .max(LOGIN_MAX_LENGTH, `Username must be at most ${LOGIN_MAX_LENGTH} characters`)
  .regex(
    LOGIN_PATTERN,
    "Username may only contain alphanumeric characters, dots, hyphens, or underscores",
  );

/**
 * A registration carrying a login, and — with the operator's switch — an
 * e-mail.
 *
 * The login is required in every mode: the panel's sign-up contract is
 * login + password, and the switch adds the address as a second identifier,
 * never a replacement. The schema cannot see the switch (it has no request),
 * so the e-mail is optional here and the handler demands it when the policy
 * says so.
 */
const registerSchema = z
  .object({
    username: registerLoginSchema,
    email: z
      .string()
      .trim()
      .max(254, "Email must be at most 254 characters")
      .email("Email must be a valid address")
      .optional(),
    passwordHash: z
      .string()
      .length(64, "Password hash must be a 64-character SHA-256 hex string")
      .regex(/^[a-f0-9]+$/i, "Password hash must be a valid hex string"),
    // Optional referral code from the invite link (`/register?ref=<code>`).
    referralCode: z.string().min(1).max(64).optional(),
    // Optional client-side UTM (server still stamps IP/UA/Referer from the request).
    utm: utmSchema,
    /**
     * Legal documents the applicant ticked on the form.
     *
     * Sent WITH the registration rather than confirmed after it: the panel
     * refuses before writing a row, so a decline leaves nothing behind and there
     * is no orphaned account to delete. The panel checks this again — the form
     * can be bypassed by posting here directly.
     */
    acceptedLegalDocuments: z
      // Derived from the shared list rather than restated. Both the members
      // AND the cap used to be literals here, so adding a document to the
      // panel would have refused every registration that ticked it — the
      // enum on the value and the `.max()` on the length, twice over.
      .array(z.enum(LEGAL_DOCUMENT_KEYS))
      .max(LEGAL_DOCUMENT_KEYS.length)
      .optional(),
  });

// Claim: mandatory first-entry onboarding for an authenticated Telegram-first
// user who has a `User` but no `WebAccount`. Same field rules as register.
const claimSchema = z.object({
  username: z
    .string()
    .min(LOGIN_MIN_LENGTH, `Username must be at least ${LOGIN_MIN_LENGTH} characters`)
    .max(LOGIN_MAX_LENGTH, `Username must be at most ${LOGIN_MAX_LENGTH} characters`)
    .regex(
      LOGIN_PATTERN,
      "Username may only contain alphanumeric characters, dots, hyphens, or underscores",
    ),
  passwordHash: z
    .string()
    .length(64, "Password hash must be a 64-character SHA-256 hex string")
    .regex(/^[a-f0-9]+$/i, "Password hash must be a valid hex string"),
});

/**
 * Sign-in body.
 *
 * `password` is the CLEAR TEXT (inside TLS), and `passwordHash` is
 * `sha256(password)` from a cabinet that still computes it — the shape the
 * cabinet sent INSTEAD of the password until this change, and what lets an
 * account whose row still holds `scrypt(sha256(password))` sign in while it has
 * not been through the new path. At least one of the two is required.
 */
const loginSchema = z
  .object({
    username: z
      .string()
      .min(1, "Username is required")
      .max(254, "Username exceeds maximum length"),
    password: z
      .string()
      .min(1, "Password is required")
      .max(256, "Password exceeds maximum length")
      .optional(),
    passwordHash: z
      .string()
      .min(1, "Password is required")
      .max(128, "Password exceeds maximum length")
      .optional(),
  })
  .refine((value) => value.password !== undefined || value.passwordHash !== undefined, {
    message: "Password is required",
    path: ["password"],
  });

// `username` keeps its name for older bundles; it carries a login OR the e-mail
// verified on the account.
const recoverSchema = z.object({
  username: z
    .string()
    .trim()
    .min(1, "Username is required")
    .max(254, "Username exceeds maximum length"),
});

const hex64 = z
  .string()
  .length(64, "Expected a 64-character hex string")
  .regex(/^[a-f0-9]+$/i, "Expected a hex string");

const resetPasswordSchema = z.object({
  token: hex64,
  // The new password, hashed in the browser exactly as on registration.
  passwordHash: hex64,
});

// `link` is what a cabinet screen from before recovery by login still sends,
// and what a panel that cannot do it still needs; the route decides below.
const subscriptionRecoverySchema = z.object({
  link: z.string().trim().min(1).max(4096).optional(),
  username: z.string().trim().min(1).max(64),
});

// A first password: only the new one — the account has no current one.
const firstPasswordSchema = z.object({
  newPasswordHash: hex64,
});

/**
 * The panel's `sessionsRevokedAt` as the floor of this browser's new session,
 * or `undefined` from a panel older than the sign-out (which revoked nothing).
 */
function revocationFloor(sessionsRevokedAt: unknown): number | undefined {
  if (typeof sessionsRevokedAt !== "string") return undefined;
  const at = Date.parse(sessionsRevokedAt);
  return Number.isNaN(at) ? undefined : at;
}

/**
 * After a change that signed every session of the account out — a password
 * change, a first password, «Выйти на всех устройствах» — this browser carries
 * on, on a fresh session counting from that moment. A panel older than the
 * sign-out sends no moment and revoked nothing, so the session stays as it is.
 * A renewal that fails does not undo the change: this browser is then signed
 * out at its next check like the others, and signs in again.
 */
async function continueAfterRevocation(
  req: Request,
  sessionsRevokedAt: unknown,
  context: string,
): Promise<void> {
  const authFloor = revocationFloor(sessionsRevokedAt);
  if (authFloor === undefined) return;
  try {
    await req.renewWebSession({ authFloor });
  } catch (err) {
    getRequestLogger(req).error({ err }, `${context}: renewing the session failed`);
  }
}

/**
 * Change-password body.
 *
 * Both passwords are CLEAR TEXT (inside TLS) — as they are on sign-in — and
 * `currentPasswordHash` is `sha256(currentPassword)` from a cabinet that still
 * computes it, which is what lets an account whose row holds the old,
 * digest-derived shape through. The new password is stored in the plain-text
 * shape by the panel whatever arrived here.
 */
const changePasswordSchema = z
  .object({
    currentPassword: z
      .string()
      .min(1, "Current password is required")
      .max(256, "Current password exceeds maximum length")
      .optional(),
    currentPasswordHash: z
      .string()
      .length(64, "Current password hash must be a 64-character SHA-256 hex string")
      .regex(/^[a-f0-9]+$/i, "Current password hash must be a valid hex string")
      .optional(),
    newPassword: z
      .string()
      .min(8, "New password must be at least 8 characters")
      .max(256, "New password must be at most 256 characters")
      .optional(),
    newPasswordHash: z
      .string()
      .length(64, "New password hash must be a 64-character SHA-256 hex string")
      .regex(/^[a-f0-9]+$/i, "New password hash must be a valid hex string")
      .optional(),
  })
  .refine((value) => value.currentPassword !== undefined || value.currentPasswordHash !== undefined, {
    message: "Current password is required",
    path: ["currentPassword"],
  })
  .refine((value) => value.newPassword !== undefined || value.newPasswordHash !== undefined, {
    message: "New password is required",
    path: ["newPassword"],
  });

// ── Client error shaping ────────────────────────────────────────────────────
// Public Mini App users must never see operator/env diagnostics (Origin/CSRF,
// BOT_TOKEN, REIWA_DOMAIN, upstream dumps). Those go in `debug` only when the
// authenticated Telegram id equals BOT_DEV_ID. Product AccessMode codes are
// public by design and do not use this helper.

function isBotDevTelegramId(
  telegramId: string | null | undefined,
  config: ReiwaConfig,
): boolean {
  if (!telegramId || config.BOT_DEV_ID == null) return false;
  return telegramId === String(config.BOT_DEV_ID);
}

/**
 * The sentences the panel refuses a blocked Telegram account's bootstrap with
 * (rezeis-admin `internal-user-edge.service.ts`): an existing account that is
 * blocked, and an identity on the blocklist. Both carry `USER_BLOCKED`, which
 * the panel's error filter strips up to 0.9.7.70; the sentence survives it.
 * Read only when the body names no code.
 */
const BLOCKED_BOOTSTRAP_SENTENCES: ReadonlySet<string> = new Set([
  "This account is blocked",
  "Registration is not available for this account",
]);

function bootstrapClientError(input: {
  message: string;
  code?: string;
  telegramId?: string | null;
  config: ReiwaConfig;
  debug?: string;
}): { message: string; code?: string; debug?: string } {
  const body: { message: string; code?: string; debug?: string } = {
    message: input.message,
  };
  if (input.code) body.code = input.code;
  if (input.debug && isBotDevTelegramId(input.telegramId, input.config)) {
    body.debug = input.debug;
  }
  return body;
}

/**
 * Whether the panel allows registration by e-mail — its `emailRegistration`
 * switch, delivered inside the platform policy.
 *
 * OFF unless the panel says otherwise: an older panel sends no such field, and
 * a policy nobody could read is the old login form rather than a guess. The
 * panel refuses an address-only registration itself, so guessing here could
 * only turn a working form into a refused one.
 */
async function isEmailRegistrationEnabled(adminClient: AdminClient | null): Promise<boolean> {
  try {
    const policy = await getPolicyCache(adminClient).get();
    return policy.emailRegistration === true;
  } catch {
    return false;
  }
}

// ── Router Factory ──────────────────────────────────────────────────────────

export function createAuthRouter(deps: {
  adminClient: AdminClient | null;
  sessionStore: SessionStore | null;
  webSessionStore: WebSessionStore | null;
  config: ReiwaConfig;
}) {
  const { adminClient, sessionStore, webSessionStore, config } = deps;
  const requireSession = createSessionMiddleware(sessionStore);
  const router = Router();

  // Get Redis instance for rate limiting and brute-force detection
  const getRedis = () => webSessionStore?.getRedis() ?? null;
  const redis = getRedis();

  // Create endpoint-specific rate limiters
  const loginRateLimiter = createRedisRateLimiter(redis, "login");
  // The bot's magic link and the social sign-in flow had no business sharing the
  // password form's budget (5 wrong passwords per 15 min per address): a stale
  // link or a tap on "Войти через Google" is not a guess. See `RATE_LIMITS`.
  const botSigninRateLimiter = createRedisRateLimiter(redis, "botSignin");
  const oauthRateLimiter = createRedisRateLimiter(redis, "oauth");
  // Finishing a social sign-up needs the session it created, so it is metered
  // by the account, not by an address a whole carrier shares. It is no place to
  // guess anything: the login it sets is the caller's own.
  const finishSetupAccountLimiter = createAccountRateLimiter({ windowMs: 15 * 60 * 1000, limit: 20 });
  const finishSetupRateLimiter: RequestHandler = (req, res, next) => {
    if (!req.webSession) {
      // No session: the handler answers 401 and there is nothing to meter.
      next();
      return;
    }
    finishSetupAccountLimiter(req, res, next);
  };
  // The Mini App's two sign-in routes, metered by what the launch proves and not
  // by the address it came from (`telegram-launch-limits.ts`).
  const telegramBootstrapLimiter = createTelegramLaunchLimiter({
    kind: "bootstrap",
    botToken: config.BOT_TOKEN,
  });
  const telegramLinkExistingLimiter = createTelegramLaunchLimiter({
    kind: "link-existing",
    botToken: config.BOT_TOKEN,
  });
  const registerRateLimiter = createRedisRateLimiter(redis, "register");
  const recoverRateLimiter = createRedisRateLimiter(redis, "recover");
  const passwordResetLimiter = createRedisRateLimiter(redis, "passwordReset");
  const passwordResetInspectLimiter = createRedisRateLimiter(redis, "passwordResetInspect");
  const recoverSubscriptionLimiter = createRedisRateLimiter(redis, "recoverSubscription");
  // What the panel announced about itself in the version poll. Nothing known is
  // "cannot": a panel that says nothing is asked the way it has always been.
  const panelCapabilities = redis !== null
    ? new RedisPanelCapabilities({ redis })
    : NOOP_PANEL_CAPABILITIES;

  // Create brute-force detection middleware
  const bruteForceDetection = createAuthBruteForceDetection(getRedis);

  // A credential changes on `/auth/change-password`: a session signed out a
  // moment ago must not get its last minute in (`fresh-session-check.ts`).
  const requireFreshSession = createFreshSessionCheck(adminClient?.webAuth ?? null);

  // ── GET /api/v1/auth/bot-signin ─────────────────────────────────────────────
  //
  // Magic-link entry point: reiwa-bot embeds `?signin=<token>` into the
  // Cabinet URL it shows in Telegram. The SPA's WebHomePage redirects
  // the browser here on first paint when it sees the query param.
  // Single-use; the token is consumed atomically on the admin side so
  // a refreshed page can't replay the auth.
  //
  // Auth: the token itself. We rate-limit it (`botSignin`: failed attempts
  // only, per address) because invalid tokens are a brute-force surface too —
  // without rate limiting an attacker could try millions of token guesses
  // against the consume endpoint. A guess is hopeless (256 bits), so the budget
  // is sized for stale links, not for passwords.
  //
  // Returns:
  //   - 200 + `{ success: true, redirectUrl: "/dashboard" }` on success
  //     (cookie is set as a side-effect; SPA does the actual nav).
  //   - 401 + `{ success: false, message: "..." }` on bad / expired token.
  router.post("/auth/bot-signin", botSigninRateLimiter, async (req: Request, res: Response) => {
    try {
      const token = typeof req.body?.token === "string" ? req.body.token : null;
      if (token === null || token.length !== 64 || !/^[a-f0-9]+$/i.test(token)) {
        res.status(401).json({ success: false, message: "Invalid or expired link" });
        return;
      }
      if (!adminClient) {
        res.status(503).json({ success: false, message: "Service unavailable" });
        return;
      }
      const result = await adminClient.webAuth.consumeBotSigninToken(token);
      if (result.userId === null) {
        // Token was unknown / expired / already consumed.
        res.status(401).json({ success: false, message: "Invalid or expired link" });
        return;
      }
      try {
        await req.createWebSession(result.userId);
      } catch (err) {
        getRequestLogger(req).error({ err }, "auth/bot-signin createWebSession failed");
        res.status(500).json({ success: false, message: "Failed to create session" });
        return;
      }
      // An account the bot created counts for the web ad this browser arrived
      // from: a visitor who clicked the ad, went on to the bot and came back
      // through its cabinet link used to be an open and never a registration.
      // Only once the session exists, and before the answer, so a claimed cookie
      // can still be expired on it. Never throws. No newness check here: rezeis
      // refuses to attribute an account that is not new (`isNewAccountAtTouch`,
      // 24 hours), so an old customer signing in with a parked code acquires
      // nothing.
      await claimAdAttribution(req, res, adminClient, result.userId);
      res.json({
        success: true,
        redirectUrl: "/dashboard",
      });
    } catch (e: unknown) {
      getRequestLogger(req).error({ err: e }, "auth/bot-signin failed");
      res.status(500).json({ success: false, message: "Internal server error" });
    }
  });

  // ── POST /api/v1/auth/check-username ────────────────────────────────────────
  // Non-mutating availability probe used by the register form for live
  // feedback. Deliberately NOT behind the register rate limiter (that
  // limiter exists to throttle real account creation, 5/h). This is a
  // read-only lookup, so it only carries the generic /api limiter.
  router.post("/auth/check-username", async (req: Request, res: Response) => {
    try {
      const username =
        typeof req.body?.username === "string" ? req.body.username : "";
      // Mirror the SPA's format rules — the panel's own login shape, through
      // the one module that defines it; bail cheaply on obviously bad input.
      if (loginProblem(username) !== null) {
        res.json({ available: false });
        return;
      }
      if (!adminClient) {
        // Can't verify — don't block the user, let submit be the source of truth.
        res.json({ available: true });
        return;
      }
      const result = await adminClient.webAuth.checkLogin(username);
      res.json({ available: result.available });
    } catch (e: unknown) {
      getRequestLogger(req).warn({ err: e }, "auth/check-username failed");
      // Non-fatal: assume available and let the real submit decide.
      res.json({ available: true });
    }
  });

  // ── POST /api/v1/auth/register ──────────────────────────────────────────────
  router.post(
    "/auth/register",
    registerRateLimiter,
    requireMode('register', {
      hasInvite: (req): boolean => {
        const code = (req.body as { referralCode?: unknown } | undefined)?.referralCode;
        return typeof code === 'string' && code.trim().length > 0;
      },
    }),
    async (req: Request, res: Response) => {
    // The address this registration sent, when the operator's switch let it:
    // the catch below names a collision on either identifier.
    let registeredEmail: string | undefined;
    try {
      // Validate request body with Zod
      const parsed = registerSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          message: "Validation failed",
          errors: parsed.error.issues.map((i) => ({
            field: i.path.join("."),
            message: i.message,
          })),
        });
        return;
      }

      const { username, email, passwordHash, referralCode, utm, acceptedLegalDocuments } =
        parsed.data;

      if (!adminClient) {
        res.status(503).json({ message: "Service unavailable. Please retry after 30 seconds." });
        return;
      }

      // The e-mail is a second identifier only with the operator's switch.
      // Switched on, it is required — the panel's register refuses a body
      // without one, so the refusal happens here rather than on a round trip.
      // Switched off, an address changes nothing: the login stays the one
      // requirement.
      const emailRegistration = await isEmailRegistrationEnabled(adminClient);
      if (emailRegistration && email === undefined) {
        res.status(400).json({
          message: "Validation failed",
          errors: [{ field: "email", message: "Email is required" }],
        });
        return;
      }
      // Both go to the panel when the form sent both: the account keeps the
      // login the customer chose and gains the address. A login alone is the
      // old registration, unchanged.
      registeredEmail = emailRegistration ? email : undefined;

      const ip = req.ip ?? req.socket.remoteAddress ?? null;
      const userAgent = typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : null;
      const refererHeader = req.headers.referer ?? req.headers.referrer;
      const referer = typeof refererHeader === "string" ? refererHeader : null;

      // Proxy to Rezeis_Admin
      const result = await adminClient.webAuth.register(username ?? null, passwordHash, {
        ...(registeredEmail !== undefined ? { email: registeredEmail } : {}),
        ...(referralCode ? { referralCode } : {}),
        ...(acceptedLegalDocuments ? { acceptedLegalDocuments } : {}),
        registrationSnapshot: {
          channel: "web",
          ip,
          userAgent,
          referer,
          utm: utm ?? null,
        },
      });

      // Create web session — isolated so a session-store failure after a
      // successful account creation isn't misclassified as an upstream
      // registration error (e.g. a spurious 409) by the catch below.
      try {
        await req.createWebSession(result.userId);
      } catch (err) {
        getRequestLogger(req).error({ err }, "auth/register createWebSession failed");
        res.status(500).json({ message: "Account created but session setup failed. Please sign in." });
        return;
      }

      // Advertising first-touch. The open was already counted anonymously when
      // the browser landed on `?campaign=ad_<code>` (see `ad-capture`), so this
      // only binds the fresh account to the placement — `attributeOnly` keeps
      // one landing worth one open. Same helper as the social-login path, so the
      // two cannot drift.
      await claimAdAttribution(req, res, adminClient, result.userId);

      res.json({
        success: true,
        redirectUrl: "/dashboard",
      });
    } catch (e: unknown) {
      const { status: upstreamStatus, message: errMsg } = describeUpstreamError(e);

      // Handle specific error responses from Rezeis_Admin
      if (isUpstreamStatus(e, 403)) {
        // Forward the panel's reason code. Registration is refused at 403 for
        // several unrelated causes — access mode, a missing invite, missing
        // consent to a legal document — and without the code every one of them
        // reaches the visitor as "registration is disabled", which is wrong and
        // unactionable whenever registration is in fact enabled. The prose stays
        // generic; the code is what the SPA branches on.
        const code = readUpstreamCode(e);
        res.status(403).json(
          code === null
            ? { message: "Registration is currently disabled" }
            : { code, message: "Registration is currently disabled" },
        );
        return;
      }
      if (
        isUpstreamStatus(e, 409) ||
        errMsg.toLowerCase().includes("username") ||
        // An e-mail registration can be refused for the address itself, and
        // the panel's sentence is the only hint at which of the two collided.
        (registeredEmail !== undefined && errMsg.toLowerCase().includes("email"))
      ) {
        res.status(409).json({
          message:
            registeredEmail !== undefined
              ? "This e-mail or username is already taken"
              : "Username is already taken",
        });
        return;
      }
      if (isUpstreamStatus(e, 503) || errMsg.includes("unavailable")) {
        res.status(503).json({ message: "Service unavailable. Please retry after 30 seconds." });
        return;
      }

      // A non-classified failure reaching here means rezeis-admin returned
      // something other than 403/409/503 (e.g. 401 from a mismatched internal
      // JWT secret, a network error when the admin container is unreachable,
      // or a 500 from a Prisma error on a DB that hasn't had migrations
      // applied). Log the upstream status alongside the message so operators
      // can tell these apart from the reiwa logs alone, instead of seeing an
      // opaque "Internal server error".
      getRequestLogger(req).error(
        { err: errMsg, upstreamStatus },
        "auth/register failed",
      );
      res.status(500).json({ message: "Internal server error" });
    }
  });

  // ── POST /api/v1/auth/login ─────────────────────────────────────────────────
  router.post(
    "/auth/login",
    loginRateLimiter,
    requireMode('login'),
    bruteForceDetection,
    async (req: Request, res: Response) => {
      try {
        // Validate request body with Zod
        const parsed = loginSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({
            message: "Validation failed",
            errors: parsed.error.issues.map((i) => ({
              field: i.path.join("."),
              message: i.message,
            })),
          });
          return;
        }

        const { username, password, passwordHash } = parsed.data;

        if (!adminClient) {
          // Internal failure after credential validation attempt — treat as invalid credentials
          res.status(401).json({ message: "Invalid username or password" });
          return;
        }

        // Proxy to Rezeis_Admin. The CLEAR TEXT goes first, the old digest
        // beside it: the panel verifies the text, falls back to the digest for
        // an account whose row still holds `scrypt(sha256(password))`, and
        // re-saves that row from the text. A cabinet older than this route sends
        // the digest ALONE — it stands in for the text, and no pair is claimed
        // (the panel would ignore a digest that merely repeats the text).
        const clearText = password ?? passwordHash ?? '';
        let result: {
          userId: string;
          requiresPasswordChange: boolean;
          telegramLinked: boolean;
          emailVerified: boolean;
        };

        try {
          result = await adminClient.webAuth.login(
            username,
            clearText,
            password === undefined ? undefined : passwordHash,
          );
        } catch (loginError: unknown) {
          // A refused sign-in may be an account imported WITHOUT a password —
          // one the panel no longer lets anybody claim by typing one. Its owner
          // gets in through a reset link, which the panel sends here.
          if (isUpstreamStatus(loginError, 401)) {
            const firstPassword = await askFirstPasswordLink(adminClient, username, config, req);
            if (firstPassword !== null) {
              // A distinct answer, deliberately. It tells a visitor nothing they
              // could not learn already — whether a login exists is public
              // through `/auth/check-username` — and it is the only thing that
              // gets the real owner in. No session is opened, and the typed
              // password was never looked at.
              res.status(401).json({
                code: "PASSWORD_NOT_SET",
                delivery: firstPassword,
                message: "This account has no password yet",
              });
              return;
            }
          }
          // Authentication failure — generic error (no username/password distinction)
          // Deny authentication even if the error message fails to display
          res.status(401).json({ message: "Invalid username or password" });
          return;
        }

        // Create web session — activate suppression mechanisms during successful auth
        try {
          await req.createWebSession(result.userId);
        } catch {
          // Internal authentication failure after credential validation
          // Treat as invalid credentials and show generic error message
          res.status(401).json({ message: "Invalid username or password" });
          return;
        }

        // Determine redirect based on requiresPasswordChange
        // Suppression flags are activated: suppress error displays and password change
        // redirects during successful authentication flow
        const redirectUrl = result.requiresPasswordChange
          ? "/change-password"
          : "/dashboard";

        res.json({
          success: true,
          redirectUrl,
          requiresPasswordChange: result.requiresPasswordChange,
          suppressErrors: true,
          suppressPasswordChangeRedirect: true,
        });
      } catch (e: unknown) {
        getRequestLogger(req).error({ err: e }, "auth/login failed");
        // Any unexpected error — deny authentication with generic message
        res.status(401).json({ message: "Invalid username or password" });
      }
    },
  );

  // ── POST /api/v1/auth/logout ────────────────────────────────────────────────
  router.post("/auth/logout", async (req: Request, res: Response) => {
    try {
      // Destroy server-side session and clear session cookie
      // This also supports session destruction through inactivity timeouts,
      // administrative actions, and other system-initiated mechanisms
      // (those are handled by the WebSessionStore TTL and admin endpoints)
      await req.destroyWebSession();

      // Also destroy the legacy session if present
      const legacySessionId = req.cookies?.reiwa_session as string | undefined;
      if (legacySessionId && sessionStore) {
        await sessionStore.destroy(legacySessionId);
        res.clearCookie("reiwa_session");
      }

      res.json({ success: true });
    } catch (e: unknown) {
      getRequestLogger(req).error({ err: e }, "auth/logout failed");
      // Even on error, clear cookies client-side
      res.clearCookie("reiwa_web_session", { path: "/" });
      res.clearCookie("reiwa_session");
      res.json({ success: true });
    }
  });

  // ── POST /api/v1/auth/recover ───────────────────────────────────────────────
  //
  // "Forgot password". The panel sends a reset link to the account's Telegram
  // and/or verified e-mail and answers at once; delivery runs behind the
  // answer. What the VISITOR gets is the same for every login — existing or
  // not, linked or not — so this form cannot be used to find out whether a
  // login exists or where it can be reached. The panel's `method` stays here.
  //
  // It used to be forwarded, together with a sentence per method, and the SPA
  // then told the customer "a confirmation was sent to your Telegram" while
  // nothing at all had been sent.
  router.post(
    "/auth/recover",
    recoverRateLimiter,
    bruteForceDetection,
    async (req: Request, res: Response) => {
      const parsed = recoverSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          message: "Validation failed",
          errors: parsed.error.issues.map((i) => ({
            field: i.path.join("."),
            message: i.message,
          })),
        });
        return;
      }
      if (!adminClient) {
        res.status(503).json({ message: "Service unavailable. Please retry after 30 seconds." });
        return;
      }
      const identifier = parsed.data.username;
      // Shorter than any login can be: nothing to look up, and the answer is
      // still the uniform one.
      if (identifier.length < 3) {
        res.json(RECOVER_ACCEPTED);
        return;
      }
      try {
        const result = await adminClient.webAuth.requestPasswordReset(
          identifier,
          // THIS cabinet's configured address — never the request's Host
          // header, which the visitor controls and would redirect the link.
          resolveReiwaPublicUrl(config),
        );
        res.json(result.resetLinks === true ? RECOVER_ACCEPTED : RECOVER_UNAVAILABLE);
      } catch (e: unknown) {
        // An older panel has no such route. Saying so is the same for every
        // visitor, so it tells nobody anything about an account.
        if (isUpstreamStatus(e, 404)) {
          res.json(RECOVER_UNAVAILABLE);
          return;
        }
        const { status: upstreamStatus, message } = describeUpstreamError(e);
        getRequestLogger(req).error({ err: message, upstreamStatus }, "auth/recover failed");
        res.status(503).json({ message: "Service unavailable. Please retry after 30 seconds." });
      }
    },
  );

  // ── POST /api/v1/auth/reset-password/inspect ────────────────────────────────
  //
  // Whether a reset link still works, and for which login — so the page can
  // say "expired" or "already used" before anyone types a new password, and
  // can name the login (the customer may have forgotten it). Spends nothing.
  router.post("/auth/reset-password/inspect", passwordResetInspectLimiter, async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    const parsed = hex64.safeParse(req.body?.token);
    if (!parsed.success) {
      res.json({ status: "expired" });
      return;
    }
    if (!adminClient) {
      res.status(503).json({ code: "RESET_UNAVAILABLE", message: "Service unavailable" });
      return;
    }
    try {
      const result = await adminClient.webAuth.inspectPasswordReset(parsed.data);
      if (result.status === "valid") {
        res.json({ status: "valid", login: result.login, expiresAt: result.expiresAt });
        return;
      }
      res.json({ status: result.status === "used" ? "used" : "expired" });
    } catch (e: unknown) {
      const { status: upstreamStatus, message } = describeUpstreamError(e);
      getRequestLogger(req).warn({ err: message, upstreamStatus }, "auth/reset-password/inspect failed");
      res.status(503).json({ code: "RESET_UNAVAILABLE", message: "Service unavailable" });
    }
  });

  // ── POST /api/v1/auth/reset-password ────────────────────────────────────────
  //
  // Spend a reset link, set the new password, and sign the customer in the
  // way register and login do. The token is single-use at the panel (one Redis
  // step); this route has its own budget (`RATE_LIMITS.passwordReset`), so a
  // few wrong passwords on the sign-in form cannot block the reset that fixes
  // them.
  //
  // Every other session of the account ends: the panel writes the moment of
  // the reset (`sessionsRevokedAt`) with the new password, and each session
  // that started before it is signed out at its next check (at most a minute
  // away — `SESSION_REVOCATION_CHECK_INTERVAL_MS`). The session opened here
  // counts from that moment, so it is not one of them.
  router.post("/auth/reset-password", passwordResetLimiter, async (req: AuthRequest, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    const parsed = resetPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: "VALIDATION_FAILED", message: "Validation failed" });
      return;
    }
    if (!adminClient) {
      res.status(503).json({ code: "RESET_UNAVAILABLE", message: "Service unavailable" });
      return;
    }
    let result;
    try {
      result = await adminClient.webAuth.consumePasswordReset(parsed.data.token, parsed.data.passwordHash);
    } catch (e: unknown) {
      const { status: upstreamStatus, message } = describeUpstreamError(e);
      getRequestLogger(req).error({ err: message, upstreamStatus }, "auth/reset-password failed");
      res.status(503).json({ code: "RESET_UNAVAILABLE", message: "Service unavailable" });
      return;
    }
    if (result.status !== "ok") {
      res.status(410).json(
        result.status === "used"
          ? { code: "RESET_LINK_USED", message: "This link has already been used" }
          : { code: "RESET_LINK_EXPIRED", message: "This link has expired" },
      );
      return;
    }
    // Whoever was signed in in this browser before is not who the link was for.
    try {
      await req.destroyWebSession?.();
    } catch {
      /* best-effort: createWebSession below replaces the cookie anyway */
    }
    try {
      // A panel older than the sign-out sends no moment: opened as before.
      const authFloor = revocationFloor(result.sessionsRevokedAt);
      if (authFloor === undefined) await req.createWebSession(result.userId);
      else await req.createWebSession(result.userId, { authFloor });
    } catch (err) {
      getRequestLogger(req).error({ err }, "auth/reset-password createWebSession failed");
      // The password IS changed. The login rides along so the page can hand it
      // to the sign-in form — the customer may be here because they forgot it.
      res.status(500).json({
        code: "SESSION_FAILED",
        message: "Password changed but session setup failed. Please sign in.",
        login: result.login,
      });
      return;
    }
    res.json({ success: true, redirectUrl: "/dashboard", login: result.login });
  });

  // ── POST /api/v1/auth/recover/subscription ──────────────────────────────────
  //
  // Recovery for a customer with neither Telegram nor e-mail. The route keeps
  // the name it had when the VPN subscription link was the proof.
  //
  // A panel that announces `panel.login-recovery` wants the LOGIN ALONE (the
  // owner's decision: the login is enough, though it is no secret), and the
  // route sends it nothing else — a `link` from an older screen is dropped. A
  // panel that does not announce it still requires the link beside the login,
  // so without one the request is refused here as malformed instead of being
  // sent to a panel that would answer 400 to the whole call.
  //
  // Either way the panel lets this path set a password ONLY for an account that
  // has no other way in; an account with Telegram or a verified e-mail gets the
  // ordinary reset link there instead, and the visitor gets the answer the
  // "forgot password" form gives everybody. On success the reset token comes
  // back in the BODY — the SPA carries it to `/reset-password` in memory, never
  // in an address that would land in history or a Referer.
  router.post("/auth/recover/subscription", recoverSubscriptionLimiter, async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    const parsed = subscriptionRecoverySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: "VALIDATION_FAILED", message: "Validation failed" });
      return;
    }
    if (!adminClient) {
      res.status(503).json({ code: "RECOVERY_UNAVAILABLE", message: "Service unavailable" });
      return;
    }
    const byLogin = await panelCapabilities.can(PANEL_CAPABILITY.loginRecovery);
    if (!byLogin && parsed.data.link === undefined) {
      res.status(400).json({ code: "VALIDATION_FAILED", message: "Validation failed" });
      return;
    }
    try {
      const result = await adminClient.webAuth.recoverPasswordBySubscription({
        ...(byLogin || parsed.data.link === undefined ? {} : { link: parsed.data.link }),
        login: parsed.data.username,
        clientIp: req.ip ?? req.socket.remoteAddress ?? null,
        // THIS cabinet's configured address — the reset link sent to the
        // account's channels points there, never at the request's Host.
        cabinetUrl: resolveReiwaPublicUrl(config),
      });
      switch (result.status) {
        case "verified":
          res.json({
            status: "verified",
            success: true,
            token: result.token,
            login: result.login,
            expiresAt: result.expiresAt,
          });
          return;
        case "sent_to_channels":
          res.json(RECOVER_ACCEPTED);
          return;
        case "mismatch":
          res.status(400).json({
            code: "NOT_VERIFIED",
            message: byLogin ? "Could not recover access with this login" : "Could not verify the link and the login",
          });
          return;
        case "disabled":
          // The operator switched this path off. The panel says so before it
          // looks anything up, so this answer is the same for every visitor.
          res.status(403).json({
            code: "RECOVERY_DISABLED",
            message: byLogin
              ? "Password recovery by login is turned off"
              : "Password recovery by subscription link is turned off",
          });
          return;
        case "rate_limited":
          res.setHeader("Retry-After", String(result.retryAfterSeconds));
          res.status(429).json({ code: "RATE_LIMITED", retryAfter: result.retryAfterSeconds });
          return;
        default:
          res.status(503).json({ code: "RECOVERY_UNAVAILABLE", message: "Service unavailable" });
      }
    } catch (e: unknown) {
      const { status: upstreamStatus, message } = describeUpstreamError(e);
      getRequestLogger(req).warn({ err: message, upstreamStatus }, "auth/recover/subscription failed");
      res.status(503).json({ code: "RECOVERY_UNAVAILABLE", message: "Service unavailable" });
    }
  });

  // ── GET /api/v1/auth/status ─────────────────────────────────────────────────
  router.get("/auth/status", async (req: Request, res: Response) => {
    try {
      // Check registration toggle state
      let isRegistrationEnabled = false;
      if (adminClient) {
        try {
          const toggleResult = await adminClient.system.getRegistrationToggle();
          isRegistrationEnabled = toggleResult.enabled;
        } catch {
          // If we can't fetch toggle state, default to disabled
          isRegistrationEnabled = false;
        }
      }

      // Validate server-side session exists
      const hasSessionCookie = !!req.webSessionId;
      const hasServerSession = !!req.webSession;

      // Session validation logic per requirements:
      // - If server-side session is missing while cookie remains → already handled by
      //   web session middleware (clears stale cookie). After middleware runs,
      //   webSession will be null and webSessionId will be null.
      // - If session cookie is missing regardless of server-side session state → deny access
      // - If both are absent → deny access
      // - If 'active session' flag detected while both cookie and server-side session
      //   are absent → treat flag as invalid and deny access

      const isAuthenticated = hasSessionCookie && hasServerSession;

      // Context from context detection middleware
      const context = req.context ?? "web";

      res.json({
        isRegistrationEnabled,
        isAuthenticated,
        context,
      });
    } catch (e: unknown) {
      getRequestLogger(req).error({ err: e }, "auth/status failed");
      res.status(500).json({ message: "Internal server error" });
    }
  });

  // ── POST /api/v1/auth/change-password ───────────────────────────────────────
  router.post("/auth/change-password", requireFreshSession, async (req: Request, res: Response) => {
    try {
      // Must be authenticated
      if (!req.webSession || !req.webSessionId) {
        res.status(401).json({ message: "Unauthorized" });
        return;
      }

      // Validate request body with Zod
      const parsed = changePasswordSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          message: "Validation failed",
          errors: parsed.error.issues.map((i) => ({
            field: i.path.join("."),
            message: i.message,
          })),
        });
        return;
      }

      const { currentPassword, currentPasswordHash, newPassword, newPasswordHash } = parsed.data;

      if (!adminClient) {
        res.status(503).json({ message: "Service unavailable. Please retry after 30 seconds." });
        return;
      }

      // Proxy to Rezeis_Admin. WHAT IS SENT IS THE CLEAR TEXT, with the old
      // digest beside it when the caller still computes one: an account whose
      // row holds `scrypt(sha256(currentPassword))` changes its password here,
      // and the panel writes the new one in the plain-text shape.
      // A request carrying only digests — a cabinet older than this route — is
      // forwarded as it always was, with the digest standing in for the text.
      const userId = req.webSession.userId;
      const result = await adminClient.webAuth.changePassword(
        userId,
        currentPassword ?? currentPasswordHash ?? '',
        newPassword ?? newPasswordHash ?? '',
        currentPassword === undefined ? undefined : currentPasswordHash,
      );

      // The panel signed every session of the account out as of the change.
      // This browser carries on, on a fresh session that counts from it.
      await continueAfterRevocation(req, result.sessionsRevokedAt, "auth/change-password");

      res.json({
        success: result.success,
        redirectUrl: "/dashboard",
      });
    } catch (e: unknown) {
      const { message: errMsg } = describeUpstreamError(e);

      // A wrong current password is the panel's 401, and only that. The word
      // "password" in the answer is no evidence of it: the panel's error filter
      // scrubs the word out of the sentence («Invalid current password» arrives
      // as «Request failed») and writes this call's own path,
      // `/api/internal/web-auth/change-password`, into EVERY error body — so
      // matching the word answered a missing web account, a panel fault or a
      // restart with «Current password is incorrect».
      if (isUpstreamStatus(e, 401)) {
        // A `code` beside the sentence: the cabinet has no way to
        // translate prose, and this refusal is one the customer has to
        // act on. The sentence stays for logs and older clients.
        res.status(401).json({
          code: "CURRENT_PASSWORD_INCORRECT",
          message: "Current password is incorrect",
        });
        return;
      }

      getRequestLogger(req).error({ err: errMsg }, "auth/change-password failed");
      res.status(500).json({ message: "Internal server error" });
    }
  });

  // ── GET /api/v1/auth/password-state ─────────────────────────────────────────
  //
  // Whether the signed-in customer's account has a password yet. The password
  // page asks before it draws its form: an account imported without one, and
  // signed in through the Mini App (which needs none), gets "set a password"
  // instead of "current and new", which it could never fill in. `null` when
  // there is no answer — an older panel, no web account, the panel down — and
  // the page keeps its ordinary form.
  router.get("/auth/password-state", async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    if (!req.webSession) {
      res.status(401).json({ message: "Unauthorized" });
      return;
    }
    if (!adminClient) {
      res.json({ hasPassword: null });
      return;
    }
    try {
      const state = await adminClient.webAuth.passwordState(req.webSession.userId);
      res.json({ hasPassword: state.hasPassword });
    } catch (e: unknown) {
      if (!isUpstreamStatus(e, 404)) {
        const { status: upstreamStatus, message } = describeUpstreamError(e);
        getRequestLogger(req).warn({ err: message, upstreamStatus }, "auth/password-state failed");
      }
      res.json({ hasPassword: null });
    }
  });

  // ── POST /api/v1/auth/first-password ────────────────────────────────────────
  //
  // A first password for the signed-in customer's account, which has none. The
  // account is the SESSION's — nothing in the body names one — and the panel
  // writes only where no password exists, so this can never replace a
  // password: not one that was there, and not one set a moment earlier.
  router.post("/auth/first-password", async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    if (!req.webSession || !req.webSessionId) {
      res.status(401).json({ message: "Unauthorized" });
      return;
    }
    const parsed = firstPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: "VALIDATION_FAILED", message: "Validation failed" });
      return;
    }
    if (!adminClient) {
      res.status(503).json({ code: "FIRST_PASSWORD_UNAVAILABLE", message: "Service unavailable" });
      return;
    }
    let result: WebFirstPasswordResult;
    try {
      result = await adminClient.webAuth.setFirstPassword(req.webSession.userId, parsed.data.newPasswordHash);
    } catch (e: unknown) {
      const { status: upstreamStatus, message } = describeUpstreamError(e);
      getRequestLogger(req).error({ err: message, upstreamStatus }, "auth/first-password failed");
      res.status(503).json({ code: "FIRST_PASSWORD_UNAVAILABLE", message: "Service unavailable" });
      return;
    }
    if (result.status === "has_password") {
      res.status(409).json({ code: "PASSWORD_ALREADY_SET", message: "This account already has a password" });
      return;
    }
    if (result.status !== "set") {
      res.status(409).json({ code: "NO_WEB_ACCOUNT", message: "This account has no login to set a password for" });
      return;
    }
    // Like any new password it signed the account's other sessions out.
    await continueAfterRevocation(req, result.sessionsRevokedAt, "auth/first-password");
    res.json({ success: true, login: result.login });
  });

  // ── POST /api/v1/auth/sessions/revoke-others ────────────────────────────────
  //
  // «Выйти на всех устройствах». Every session of the account that started
  // before now is signed out at its next check — within a minute — and this
  // browser carries on, on a fresh session. A 404 from the panel is an older
  // panel, or a customer with no web account to keep the moment in.
  router.post("/auth/sessions/revoke-others", async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    if (!req.webSession || !req.webSessionId) {
      res.status(401).json({ message: "Unauthorized" });
      return;
    }
    if (!adminClient) {
      res.status(503).json({ code: "SIGN_OUT_EVERYWHERE_UNAVAILABLE", message: "Service unavailable" });
      return;
    }
    let revoked: { readonly sessionsRevokedAt: string };
    try {
      revoked = await adminClient.webAuth.revokeSessions(req.webSession.userId);
    } catch (e: unknown) {
      const { status: upstreamStatus, message } = describeUpstreamError(e);
      getRequestLogger(req).warn({ err: message, upstreamStatus }, "auth/sessions/revoke-others failed");
      res
        .status(isUpstreamStatus(e, 404) ? 409 : 503)
        .json({ code: "SIGN_OUT_EVERYWHERE_UNAVAILABLE", message: "Signing out everywhere is not available" });
      return;
    }
    await continueAfterRevocation(req, revoked.sessionsRevokedAt, "auth/sessions/revoke-others");
    res.json({ success: true });
  });

  // ── POST /api/v1/auth/claim ─────────────────────────────────────────────────
  //
  // Mandatory first-entry onboarding: an authenticated Telegram-first user
  // (resolved into a WebSession by `/auth/telegram/bootstrap`) sets a login +
  // password so they can reach their account from a browser without Telegram.
  // The userId is taken from the server-side WebSession — NEVER from the body —
  // so a caller can only ever attach credentials to their own account.
  router.post("/auth/claim", async (req: Request, res: Response) => {
    try {
      // Must be authenticated (WebSession from Mini App bootstrap / login).
      if (!req.webSession || !req.webSessionId) {
        res.status(401).json({ message: "Unauthorized" });
        return;
      }

      const parsed = claimSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          message: "Validation failed",
          errors: parsed.error.issues.map((i) => ({
            field: i.path.join("."),
            message: i.message,
          })),
        });
        return;
      }

      const { username, passwordHash } = parsed.data;

      if (!adminClient) {
        res.status(503).json({ message: "Service unavailable. Please retry after 30 seconds." });
        return;
      }

      const userId = req.webSession.userId;
      const result = await adminClient.webAuth.claim(userId, username, passwordHash);

      res.json({
        success: true,
        userId: result.userId,
        redirectUrl: "/dashboard",
      });
    } catch (e: unknown) {
      const { status: upstreamStatus, message: errMsg } = describeUpstreamError(e);

      // Login taken / user already claimed → 409, recoverable on /claim.
      if (isUpstreamStatus(e, 409) || errMsg.toLowerCase().includes("taken")) {
        res.status(409).json({ message: "Username is already taken" });
        return;
      }
      // Policy-violating login/password → 400, recoverable on /claim.
      if (isUpstreamStatus(e, 400)) {
        res.status(400).json({ message: "Invalid login or password format" });
        return;
      }
      // Fail-closed on everything else: keep the gate shut.
      getRequestLogger(req).error({ err: errMsg, upstreamStatus }, "auth/claim failed");
      res.status(500).json({ message: "Internal server error" });
    }
  });

  // ── POST /api/v1/auth/telegram/bootstrap ────────────────────────────────────
  //
  // Telegram Mini App entry. The SPA (`/tma`) sends the signed
  // `Telegram.WebApp.initData` here; we validate it (HMAC-SHA256 keyed by the
  // bot token), ensure the User exists in rezeis-admin, then mint a real
  // **WebSession** — the SAME session model used by web login / register /
  // magic-link. This is critical: the cabinet guards authenticate against the
  // WebSession (`reiwa_web_session` cookie / `req.webSession.userId`), so a
  // Mini App user must get a WebSession, not the legacy `reiwa_session`,
  // otherwise the dashboard bounces them back to the web login form.
  //
  // We reuse the proven bot-signin machinery to turn a telegramId into the
  // canonical reiwa_id: issue a one-time token → consume it → `userId`. This
  // also resolves an EXISTING user (e.g. imported from Remnawave with a
  // subscription), so the Mini App lands on their real subscription instead
  // of creating a duplicate.
  router.post("/auth/telegram/bootstrap", telegramBootstrapLimiter, async (req, res) => {
    try {
      const initData = (req.headers.authorization ?? "").replace(
        /^tma\s+/i,
        "",
      );
      if (!initData || !config.BOT_TOKEN) {
        // Public wording stays neutral; token misconfig is operator-only (logs).
        getRequestLogger(req).error(
          { hasInitData: Boolean(initData), hasBotToken: Boolean(config.BOT_TOKEN) },
          "auth/telegram/bootstrap: missing initData or BOT_TOKEN",
        );
        res.status(400).json({ message: "Authentication unavailable" });
        return;
      }
      const tgUser = validateTelegramInitData(initData, config.BOT_TOKEN);
      if (!tgUser) {
        // Diagnostic: distinguish a hash mismatch (token/data problem) from a
        // stale auth_date (clock skew / reused initData). This unsigned parser
        // is used only for server logs — never trust it for BOT_DEV_ID gating
        // (an attacker can forge user.id without a valid hash).
        const parsed = parseUnverifiedTelegramInitData(initData);
        const ageSeconds =
          parsed !== null ? Math.floor(Date.now() / 1000) - parsed.auth_date : null;
        const diag = diagnoseTelegramInitData(initData, config.BOT_TOKEN);
        getRequestLogger(req).warn(
          {
            initDataLen: initData.length,
            parsed: parsed !== null,
            ageSeconds,
            keys: diag.keys,
            hasSignature: diag.hasSignature,
            computedPrefix: diag.computedPrefix,
            providedPrefix: diag.providedPrefix,
          },
          "auth/telegram/bootstrap: initData validation failed",
        );
        res.status(401).json({ message: "Authentication failed" });
        return;
      }
      if (!adminClient) {
        res.status(503).json({ message: "Service not configured" });
        return;
      }

      const telegramId = String(tgUser.id);

      // 1. Ensure the User row exists in rezeis-admin (idempotent).
      await adminClient.user.bootstrap({
        telegramId,
        username: tgUser.username,
        name: `${tgUser.first_name}${tgUser.last_name ? " " + tgUser.last_name : ""}`,
        language: tgUser.language_code?.toUpperCase() ?? "EN",
      });

      // 2. Resolve telegramId → canonical reiwa_id via the magic-link tokens.
      //    `token === null` means the user is blocked / unresolvable.
      const issued = await adminClient.webAuth.issueBotSigninToken(telegramId);
      if (issued.token === null) {
        getRequestLogger(req).warn(
          { telegramId },
          "auth/telegram/bootstrap: signin token issue returned null (blocked/unresolvable)",
        );
        res.status(403).json(
          bootstrapClientError({
            message: "Access denied",
            telegramId,
            config,
            debug: "issueBotSigninToken returned null (user missing or isBlocked)",
          }),
        );
        return;
      }
      const consumed = await adminClient.webAuth.consumeBotSigninToken(issued.token);
      if (consumed.userId === null) {
        getRequestLogger(req).warn(
          { telegramId },
          "auth/telegram/bootstrap: signin token consume returned null",
        );
        res.status(401).json(
          bootstrapClientError({
            message: "Authentication failed",
            telegramId,
            config,
            debug: "consumeBotSigninToken returned null (expired/already used)",
          }),
        );
        return;
      }

      // Only a signed Mini App launch can refresh the Telegram fallback.
      // A temporarily unavailable or older panel must not hold up sign-in.
      void adminClient.user.syncTelegramPhoto?.({ telegramId }, tgUser.photo_url ?? null)
        .catch(() => getRequestLogger(req).debug("Telegram profile photo sync unavailable"));

      // 3. Mint the WebSession (sets the `reiwa_web_session` cookie).
      try {
        await req.createWebSession(consumed.userId);
      } catch (err) {
        getRequestLogger(req).error({ err }, "auth/telegram/bootstrap createWebSession failed");
        res.status(500).json(
          bootstrapClientError({
            message: "Session setup failed",
            telegramId,
            config,
            debug: "createWebSession threw — check Redis / cookie config",
          }),
        );
        return;
      }

      res.json({ ok: true, redirectUrl: "/dashboard" });
    } catch (e: unknown) {
      // Best-effort identity for dev-only diagnostics when validation already
      // succeeded before the throw, or when we can still parse initData.
      const initData = (req.headers.authorization ?? "").replace(/^tma\s+/i, "");
      const maybeUser =
        initData && config.BOT_TOKEN
          ? validateTelegramInitData(initData, config.BOT_TOKEN)
          : null;
      const telegramId = maybeUser ? String(maybeUser.id) : null;

      // Access-mode gate on brand-new Telegram users (REG_BLOCKED / INVITED
      // without invite) returns 403 from rezeis-admin. Product codes are
      // public; raw upstream dumps go only to BOT_DEV_ID via `debug`.
      if (isUpstreamStatus(e, 403)) {
        const { message: body } = describeUpstreamError(e);
        let code: string | undefined;
        let message = "Access denied";
        try {
          const parsed = JSON.parse(body) as {
            code?: string;
            message?: string;
            // Nest often wraps as { statusCode, message: { code, message } }
            // or { message: string | string[] }.
          };
          const nested =
            parsed && typeof parsed === "object" && "message" in parsed
              ? parsed.message
              : null;
          if (nested && typeof nested === "object" && !Array.isArray(nested)) {
            const n = nested as { code?: string; message?: string };
            code = n.code ?? parsed.code;
            message = n.message ?? parsed.message ?? message;
          } else if (typeof nested === "string") {
            code = parsed.code;
            message = nested;
          } else if (typeof parsed.message === "string") {
            code = parsed.code;
            message = parsed.message;
          } else if (parsed.code) {
            code = parsed.code;
          }
        } catch {
          // body wasn't JSON — keep defaults
        }
        getRequestLogger(req).warn(
          { err: body, code, telegramId },
          "auth/telegram/bootstrap: upstream forbidden",
        );
        const productCodes = new Set([
          "REGISTRATION_DISABLED",
          "INVITE_REQUIRED",
          "SERVICE_RESTRICTED",
        ]);
        // Product gates: everyone sees the stable code + message.
        // Misc 403: public message only; debug only for BOT_DEV_ID.
        if (code && productCodes.has(code)) {
          res.status(403).json({ code, message });
          return;
        }
        // A blocked account, or a Telegram id on the panel's blocklist — said
        // as such, not as «try again later», which never changes. The code
        // from Rezeis Admin 0.9.7.71 (`SAFE_PRODUCT_CODES`); up to 0.9.7.70 the
        // filter strips it and forwards the sentence, read whole. A body that
        // names another code is that code, whatever its sentence.
        if (code === "USER_BLOCKED" || (code === undefined && BLOCKED_BOOTSTRAP_SENTENCES.has(message))) {
          res.status(403).json({ code: "USER_BLOCKED", message: "This account is blocked" });
          return;
        }
        res.status(403).json(
          bootstrapClientError({
            code,
            message: "Access denied",
            telegramId,
            config,
            debug: `upstream 403: ${body.slice(0, 500)}`,
          }),
        );
        return;
      }
      if (isUpstreamStatus(e, 503)) {
        res.status(503).json({
          code: "SERVICE_RESTRICTED",
          message: "Service is temporarily unavailable",
        });
        return;
      }
      getRequestLogger(req).error({ err: e, telegramId }, "auth/telegram/bootstrap failed");
      res.status(500).json(
        bootstrapClientError({
          message: "Internal server error",
          telegramId,
          config,
          debug: describeUpstreamError(e).message.slice(0, 500),
        }),
      );
    }
  });

  // ── POST /api/v1/auth/telegram/link-existing ────────────────────────────────
  //
  // Mini App "I already have an account" flow. The user proves control of the
  // Telegram id via signed `initData` (Authorization: tma <initData>) AND
  // ownership of their existing web account via login + password. rezeis binds
  // the Telegram id to that account when safe (free / same / empty shell); we
  // then re-mint the WebSession as the existing account so the subscription
  // shows up and bot→Mini App auto-login lands there. Typed refusals
  // (needs_admin_merge / other-telegram) map to 409 for the SPA to explain.
  router.post("/auth/telegram/link-existing", telegramLinkExistingLimiter, async (req: AuthRequest, res) => {
    try {
      const initData = (req.headers.authorization ?? "").replace(/^tma\s+/i, "");
      if (!initData || !config.BOT_TOKEN) {
        res.status(400).json({ message: "Missing init data or bot token not configured" });
        return;
      }
      const tgUser = validateTelegramInitData(initData, config.BOT_TOKEN);
      if (!tgUser) {
        res.status(401).json({ message: "Invalid Telegram init data" });
        return;
      }
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          message: "Validation failed",
          errors: parsed.error.issues.map((i) => ({ field: i.path.join("."), message: i.message })),
        });
        return;
      }
      if (!adminClient) {
        res.status(503).json({ message: "Service unavailable. Please retry after 30 seconds." });
        return;
      }

      const telegramId = String(tgUser.id);
      // The clear text first, the old digest beside it — as on sign-in. A
      // request that carries only the digest keeps its old meaning.
      const result = await adminClient.webAuth.telegramClaim(
        telegramId,
        parsed.data.username,
        parsed.data.password ?? parsed.data.passwordHash ?? '',
        parsed.data.password === undefined ? undefined : parsed.data.passwordHash,
      );

      if (result.status === "needs_admin_merge") {
        res.status(409).json({
          code: "NEEDS_ADMIN_MERGE",
          message: "This Telegram account already has its own history. Please contact support to merge accounts.",
        });
        return;
      }
      if (result.status === "web_account_has_other_telegram") {
        res.status(409).json({
          code: "WEB_ACCOUNT_HAS_OTHER_TELEGRAM",
          message: "This account is already linked to a different Telegram account.",
        });
        return;
      }
      if (!result.userId) {
        getRequestLogger(req).error({ status: result.status }, "auth/telegram/link-existing: linked status without userId");
        res.status(500).json({ message: "Internal server error" });
        return;
      }

      // Re-mint the WebSession as the existing account (replaces any session
      // the user held as the empty Telegram shell).
      try {
        await req.destroyWebSession?.();
      } catch {
        /* best-effort: a stale session is overwritten by createWebSession below */
      }
      await req.createWebSession(result.userId);
      res.json({ ok: true, status: result.status, redirectUrl: "/dashboard" });
    } catch (e: unknown) {
      // Invalid credentials (or a policy-violating login) come back as upstream
      // 401/400 — collapse both to a generic failure (no account enumeration).
      if (isUpstreamStatus(e, 401) || isUpstreamStatus(e, 400)) {
        res.status(401).json({ message: "Invalid login or password" });
        return;
      }
      const { status: upstreamStatus, message: errMsg } = describeUpstreamError(e);
      getRequestLogger(req).error({ err: errMsg, upstreamStatus }, "auth/telegram/link-existing failed");
      res.status(500).json({ message: "Internal server error" });
    }
  });

  // ── Legacy: POST /api/v1/auth/sign-out ──────────────────────────────────────
  router.post(
    "/auth/sign-out",
    requireSession,
    async (req: AuthRequest, res) => {
      const sessionId = req.cookies?.reiwa_session as string | undefined;
      if (sessionId && sessionStore) await sessionStore.destroy(sessionId);
      res.clearCookie("reiwa_session");
      res.json({ ok: true });
    },
  );

  // ── External auth (web-cabinet social sign-in / registration) ───────────────
  //
  // OAuth providers (Google/Yandex/Mail.ru): the browser hits `/start`, we set a
  // CSRF `state` + PKCE verifier cookie and 302 to the provider; the provider
  // redirects back to `/callback`, we validate state and forward the code to
  // rezeis (which holds the secret) to resolve the account decision. Telegram
  // is verified HERE (we hold the bot token) then resolved upstream. A new
  // sign-up mints a session and lands on `/finish-setup` (login + password stay
  // mandatory); an existing identity lands on `/dashboard`.
  const extRedirectUri = (req: Request, provider: string): string => {
    const fwd = (req.headers["x-forwarded-proto"] as string | undefined)?.split(",")[0]?.trim();
    const proto = fwd && fwd.length > 0 ? fwd : req.protocol;
    return `${proto}://${req.get("host")}/api/v1/auth/ext/${provider}/callback`;
  };
  const toUpperOAuthProvider = (p: string): "GOOGLE" | "YANDEX" | "MAILRU" | null => {
    if (p === "google") return "GOOGLE";
    if (p === "yandex") return "YANDEX";
    if (p === "mailru") return "MAILRU";
    return null;
  };
  // Superset that also maps Telegram — used for the OIDC redirect flow
  // (oauth.telegram.org) which, unlike the widget, goes through /start + code.
  const toExtProvider = (
    p: string,
  ): "GOOGLE" | "YANDEX" | "MAILRU" | "TELEGRAM" | null =>
    p === "telegram" ? "TELEGRAM" : toUpperOAuthProvider(p);
  const EXT_COOKIE_OPTS = {
    httpOnly: true,
    secure: true,
    sameSite: "lax" as const,
    maxAge: 600_000,
    path: "/api/v1/auth/ext",
  };

  router.get("/auth/ext/providers", async (req: Request, res: Response) => {
    if (!adminClient) {
      res.json({ providers: [] });
      return;
    }
    try {
      const providers = await adminClient.extAuth.listProviders();
      res.json({ providers });
    } catch (e: unknown) {
      getRequestLogger(req).warn({ err: describeUpstreamError(e).message }, "auth/ext/providers failed");
      res.json({ providers: [] });
    }
  });

  router.get("/auth/ext/:provider/start", oauthRateLimiter, async (req: Request, res: Response) => {
    const provider = String(req.params.provider);
    const upper = toExtProvider(provider);
    if (!upper || !adminClient) {
      res.redirect("/sign-in?error=ext_unavailable");
      return;
    }
    try {
      const state = randomBytes(16).toString("hex");
      const verifier = randomBytes(32).toString("base64url");
      const codeChallenge = createHash("sha256").update(verifier).digest("base64url");
      const { url } = await adminClient.extAuth.authorizeUrl({
        provider: upper,
        state,
        redirectUri: extRedirectUri(req, provider),
        codeChallenge,
      });
      // A failed start must not invalidate an in-flight sign-in in this WebView.
      res.cookie("ext_state", `${provider}:${state}`, EXT_COOKIE_OPTS);
      res.cookie("ext_verifier", verifier, EXT_COOKIE_OPTS);
      res.redirect(url);
    } catch (e: unknown) {
      getRequestLogger(req).warn({ err: describeUpstreamError(e).message }, "auth/ext/start failed");
      res.redirect("/sign-in?error=ext_failed");
    }
  });

  router.get("/auth/ext/:provider/callback", oauthRateLimiter, async (req: AuthRequest, res: Response) => {
    const provider = String(req.params.provider);
    if (!adminClient) {
      res.redirect("/sign-in?error=ext_unavailable");
      return;
    }
    try {
      let resolution;
      if (provider === "telegram" && typeof req.query.code !== "string") {
        // Classic Login Widget path (no OAuth `code`): the widget posts signed
        // fields we HMAC-verify here with the bot token.
        if (!config.BOT_TOKEN) {
          res.redirect("/sign-in?error=ext_unavailable");
          return;
        }
        const fields: Record<string, string> = {};
        for (const [k, v] of Object.entries(req.query)) {
          fields[k] = typeof v === "string" ? v : Array.isArray(v) ? String(v[0] ?? "") : "";
        }
        const tgUser = validateTelegramWidget(fields, config.BOT_TOKEN);
        if (!tgUser) {
          res.redirect("/sign-in?error=ext_failed");
          return;
        }
        const name = [tgUser.first_name, tgUser.last_name].filter(Boolean).join(" ") || tgUser.username || null;
        resolution = await adminClient.extAuth.resolveTelegram({
          providerUserId: String(tgUser.id),
          ...(name ? { name } : {}),
        });
      } else {
        // OAuth2 / OIDC authorization-code path — used by Google/Yandex/Mail.ru
        // AND by Telegram when the operator enabled its OIDC mode.
        const upper = toExtProvider(provider);
        if (!upper) {
          res.redirect("/sign-in?error=ext_unavailable");
          return;
        }
        const code = typeof req.query.code === "string" ? req.query.code : null;
        const state = typeof req.query.state === "string" ? req.query.state : null;
        const storedState = req.cookies?.ext_state as string | undefined;
        const verifier = req.cookies?.ext_verifier as string | undefined;
        // A stale callback must not consume the latest attempt's state and PKCE pair.
        if (!code || !state || !verifier || storedState !== `${provider}:${state}`) {
          res.redirect("/sign-in?error=ext_state");
          return;
        }
        res.clearCookie("ext_state", { path: "/api/v1/auth/ext" });
        res.clearCookie("ext_verifier", { path: "/api/v1/auth/ext" });
        resolution = await adminClient.extAuth.resolveOAuth({
          provider: upper,
          code,
          redirectUri: extRedirectUri(req, provider),
          codeVerifier: verifier,
        });
      }

      if (resolution.action === "denied") {
        res.redirect("/sign-in?error=denied");
        return;
      }
      await req.createWebSession(resolution.userId);
      // Only when rezeis actually minted the account. Keying this on
      // `action === 'finish_setup'` would also catch accounts that have existed
      // for months without finishing setup, and a PARTNER placement would then
      // start paying commission on a long-standing customer. rezeis independently
      // refuses to attribute an account that is not new, so the two agree.
      if (resolution.action === "finish_setup" && resolution.created === true) {
        // Inside its own try/catch and before the redirect: an exception escaping
        // here would hit the outer catch and bounce an already-authenticated user
        // to /sign-in?error=ext_failed, and the Set-Cookie would never be sent.
        try {
          await claimAdAttribution(req, res, adminClient, resolution.userId);
        } catch (err: unknown) {
          getRequestLogger(req).warn(
            { err: describeUpstreamError(err).message },
            "auth/ext/callback ad attribution failed",
          );
        }
      }
      res.redirect(resolution.action === "finish_setup" ? "/finish-setup" : "/dashboard");
    } catch (e: unknown) {
      getRequestLogger(req).warn({ err: describeUpstreamError(e).message }, "auth/ext/callback failed");
      // The provider's e-mail matches an account where the panel never verified
      // it: refused, not linked, and nobody is signed in. Said as such — "sign-in
      // failed, try again" would send the customer round the same loop forever.
      res.redirect(
        readUpstreamCode(e) === "EXTERNAL_EMAIL_UNVERIFIED_ACCOUNT"
          ? "/sign-in?error=ext_email_unverified"
          : "/sign-in?error=ext_failed",
      );
    }
  });

  const extFinishSchema = z.object({
    username: z
      .string()
      .min(LOGIN_MIN_LENGTH, `Username must be at least ${LOGIN_MIN_LENGTH} characters`)
      .max(LOGIN_MAX_LENGTH, `Username must be at most ${LOGIN_MAX_LENGTH} characters`)
      .regex(
        LOGIN_PATTERN,
        "Username may only contain alphanumeric characters, dots, hyphens, or underscores",
      ),
    passwordHash: z
      .string()
      .length(64, "Password hash must be a 64-character SHA-256 hex string")
      .regex(/^[a-f0-9]+$/i, "Password hash must be a valid hex string"),
  });

  router.post("/auth/ext/finish-setup", finishSetupRateLimiter, async (req: AuthRequest, res: Response) => {
    try {
      if (!req.webSession || !req.webSessionId) {
        res.status(401).json({ message: "Unauthorized" });
        return;
      }
      const parsed = extFinishSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ message: "Validation failed" });
        return;
      }
      if (!adminClient) {
        res.status(503).json({ message: "Service unavailable. Please retry after 30 seconds." });
        return;
      }
      await adminClient.extAuth.finishSetup({
        userId: req.webSession.userId,
        login: parsed.data.username,
        passwordHash: parsed.data.passwordHash,
      });
      res.json({ success: true, redirectUrl: "/dashboard" });
    } catch (e: unknown) {
      const { message: errMsg } = describeUpstreamError(e);
      if (isUpstreamStatus(e, 409)) {
        res.status(409).json({ message: "This login is already taken" });
        return;
      }
      getRequestLogger(req).error({ err: errMsg }, "auth/ext/finish-setup failed");
      res.status(500).json({ message: "Internal server error" });
    }
  });

  return router;
}

// ── Helpers ─────────────────────────────────────────────────────────────────

/**
 * The ONE answer "forgot password" gives, whatever the login. Frozen, so a
 * later edit cannot quietly make it depend on the account.
 */
const RECOVER_ACCEPTED = Object.freeze({
  status: "accepted" as const,
  message: "If this login exists and has Telegram or an email linked, a reset link has been sent.",
});

/** The answer when the panel does not send reset links (an older panel). */
const RECOVER_UNAVAILABLE = Object.freeze({
  status: "unavailable" as const,
  message: "Password recovery by link is not available. Please contact support.",
});

/**
 * What the sign-in page says to the owner of an account that has no password
 * yet: where the link went (`telegram` / `email`), that the hour's links
 * already went (`hourly_limit`), that the bot will send one (`bot`), or that
 * nothing could be sent right now (`unavailable`).
 */
type FirstPasswordDelivery = "telegram" | "email" | "hourly_limit" | "bot" | "unavailable";

/**
 * After a refused sign-in, has the panel send the reset link to an account
 * imported without a password. `null` for every other login — and for a panel
 * that predates the route, or cannot be asked — so the sign-in form keeps its
 * ordinary refusal.
 */
async function askFirstPasswordLink(
  adminClient: AdminClient,
  login: string,
  config: ReiwaConfig,
  req: Request,
): Promise<FirstPasswordDelivery | null> {
  let answer;
  try {
    // THIS cabinet's configured address — never the request's Host.
    answer = await adminClient.webAuth.sendFirstPasswordLink(login, resolveReiwaPublicUrl(config));
  } catch (e: unknown) {
    if (!isUpstreamStatus(e, 404)) {
      const { status: upstreamStatus, message } = describeUpstreamError(e);
      getRequestLogger(req).warn({ err: message, upstreamStatus }, "auth/login first-password check failed");
    }
    return null;
  }
  switch (answer.status) {
    case "sent":
      return answer.channel;
    case "hourly_limit":
      return "hourly_limit";
    case "use_bot":
      return "bot";
    case "unavailable":
      return "unavailable";
    default:
      return null;
  }
}
