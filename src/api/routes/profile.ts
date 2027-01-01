import { Router } from "express";
import { extensionAsset } from "../lib/extension-assets.js";
import type { AdminClient } from "../../lib/admin-client.js";
import type { SessionStore } from "../../lib/session-store.js";
import type { ReiwaConfig } from "../../config.js";
import { resolveClientIp } from "../lib/client-ip.js";
import { readGame35, input35, legacyGameAccount } from '../lib/game35.js';
import { formsHandler80 } from "../lib/forms-handler80.js";
import { favoriteHandler80 } from "../lib/favorites80.js";
import { directory70 } from "../lib/catalog70.js";
import { platform50, pluginSessionValid } from "../lib/platform50.js";
import { readTabs, tabAnswer, entrySlots, sectionSlots, placementReader, extensionComputeInput, readExtensionCompute, extensionFlowInput, readExtensionFlow, profileNoticeReader, readExtensionPoints } from "../lib/profile-notices.js";
import { createFlexibleSessionMiddleware, createOptionalSessionMiddleware } from "../middleware/session.js";
import { createFreshSessionCheck } from "../middleware/fresh-session-check.js";
import type { AuthRequest } from "../middleware/session.js";
import { resolveUserIdentity, hasUserIdentity } from "../middleware/user-identity.js";
import { getRequestLogger } from "../middleware/logger-accessor.js";
import { sendSafeError } from "../lib/error-response.js";
import { describeUpstreamError } from "../lib/upstream-error.js";
import { invalidateStaleUserSession } from "../lib/stale-user-session.js";
import { getPolicyCache } from "../../infrastructure/admin-client/policy-cache.js";
import {
  NOOP_PANEL_CAPABILITIES,
  panelCan,
  PANEL_CAPABILITY,
  RedisPanelCapabilities,
  type PanelCapabilitiesPort,
} from "../../infrastructure/config-versions/panel-capabilities.js";
import type { WebSessionStore } from "../../infrastructure/redis/session.js";

export function createProfileRouter(deps: {
  adminClient: AdminClient | null;
  sessionStore: SessionStore | null;
  config: ReiwaConfig;
  /** Where the panel's announced capabilities are kept; without it, none are known. */
  webSessionStore?: WebSessionStore | null;
}) {
  const { adminClient, sessionStore } = deps;
  const redis = deps.webSessionStore?.getRedis() ?? null;
  const panelCapabilities: PanelCapabilitiesPort =
    redis !== null ? new RedisPanelCapabilities({ redis }) : NOOP_PANEL_CAPABILITIES;
  // Identity-agnostic auth: accepts the WebSession (reiwa_id) used by
  // browser/Mini-App/magic-link logins AND the legacy Telegram session.
  // The whole profile surface (/session, /me, password, email, language)
  // is keyed by reiwa_id so web-first users with no Telegram are not
  // locked out — `getSession` previously required `telegramId` and 401'd
  // every web-auth user even after a successful login.
  const requireSession = createFlexibleSessionMiddleware(sessionStore);
  const optionalSession = createOptionalSessionMiddleware(sessionStore);
  // An e-mail verified here becomes a way into the account: a session signed
  // out a moment ago must not get its last minute in (`fresh-session-check.ts`).
  const requireFreshSession = createFreshSessionCheck(adminClient?.webAuth ?? null);
  const router = Router();

  const supportsAssets = () => panelCapabilities.can(PANEL_CAPABILITY.extensionPlacements);
  router.get("/extension-entry-assets", extensionAsset(adminClient, supportsAssets, true));
  router.get("/me/extension-assets", requireSession, extensionAsset(adminClient, supportsAssets, false));

  const placements = new Map<string, ReturnType<typeof placementReader>>();
  for (const [slots, guest] of [[entrySlots, true], [sectionSlots, false]] as const) {
    for (const slot of slots) {
      placements.set(slot, placementReader(async () => {
        if (!adminClient) return [];
        return adminClient.user.getExtensionPlacement(slot);
      }, guest));
    }
  }
  router.get("/extension-entry/:slot", async (req, res) => {
    const slot = entrySlots.find(name => name === req.params.slot);
    res.set("Cache-Control", "no-store");
    if (!slot) return res.json([]);
    // Keep the wire shape for older clients. A failed read is different
    // from a deliberate removal for an already open cosmetic entry screen.
    const panel = await panelCapabilities.read();
    if (!panelCan(panel, PANEL_CAPABILITY.extensionPlacements)) {
      return res.set("X-Reiwa-Placements", panel ? "off" : "unavailable").json([]);
    }
    const cards = await placements.get(slot)?.();
    if (cards === null) res.set("X-Reiwa-Placements", "unavailable");
    return res.json(cards ?? []);
  });
  router.get("/me/extension-placements/:slot", requireSession, async (req, res) => {
    const slot = sectionSlots.find(name => name === req.params.slot);
    res.set("Cache-Control", "private, no-store");
    if (!await panelCapabilities.can(PANEL_CAPABILITY.extensionPlacements)) {
      res.set("X-Reiwa-Placements", "off").json([]);
      return;
    }
    res.json(slot ? await placements.get(slot)?.() ?? [] : []);
  });

  router.get("/me/extension-tabs", requireSession, async (req: AuthRequest, res) => {
    res.set("Cache-Control", "private, no-store");
    const identity = resolveUserIdentity(req);
    if (!identity.userId || !adminClient || !await panelCapabilities.can(PANEL_CAPABILITY.extensionPlacements)) {
      return res.json(null);
    }
    try {
      return res.json(await readTabs(adminClient.user.getExtensionTabs(identity), identity.userId));
    } catch { return res.status(503).json(null); }
  });

  router.post("/me/extension-tabs", requireSession, requireFreshSession, async (req: AuthRequest, res) => {
    res.set("Cache-Control", "private, no-store");
    const identity = resolveUserIdentity(req);
    const parsed = tabAnswer.safeParse(req.body);
    if (!parsed.success || !identity.userId || parsed.data.accountId !== identity.userId ||
        !adminClient || !await panelCapabilities.can(PANEL_CAPABILITY.extensionPlacements)) {
      return res.status(400).json(null);
    }
    try {
      const result = await readTabs(adminClient.user.getExtensionTabs(identity, parsed.data), identity.userId);
      return result ? res.json(result) : res.status(409).json(null);
    } catch { return res.status(503).json(null); }
  });

  const notices = profileNoticeReader(async () => {
    if (!adminClient || !(await panelCapabilities.can(PANEL_CAPABILITY.extensionCards))) return [];
    return adminClient.user.getProfileNotices();
  });
  router.get("/me/extension-cards", requireSession, async (_req, res) => {
    res.set("Cache-Control", "no-store").json(await notices());
  });

  const pluginEnabled = () => panelCapabilities.can(PANEL_CAPABILITY.extensionCards);
  router.post("/me/extension-platform", requireSession, requireFreshSession,
    platform50(adminClient, sessionStore, pluginEnabled, false));
  router.post("/me/extension-platform/live", requireSession, requireFreshSession,
    platform50(adminClient, sessionStore, pluginEnabled, true));

  // Private preferences never share the directory cache or enter a guest.
  router.post("/me/extension-catalog/favorites",requireSession,requireFreshSession,
    favoriteHandler80(adminClient,sessionStore,()=>panelCapabilities.can(PANEL_CAPABILITY.extensionFavorites)));

  // Only short, common display metadata. No program, private account data
  // or acceptance is loaded here. Older panels return an empty directory.
  router.get("/me/extension-catalog", requireSession, async (req:AuthRequest,res) => {
    res.set("Cache-Control", "private, no-store");
    const empty = {version:1,items:[]};
    try {
      if (!adminClient) return res.json(empty);
      const known = await panelCapabilities.read();
      // Right after boot the first capability poll may not have run yet.
      // Keep denying access. Only the read-only directory can retry early.
      if (!known && redis && process.uptime() < 20) res.set("X-Reiwa-Catalog-Warming", "1");
      if (!panelCan(known, PANEL_CAPABILITY.extensionCatalog)) return res.json(empty);
      const identity = resolveUserIdentity(req);
      if (!hasUserIdentity(req)) return res.status(401).json(null);
      const account = identity.userId ?? (identity.telegramId
        ? await legacyGameAccount(adminClient.user.getSession({telegramId:identity.telegramId})) : undefined);
      if (!account) return res.status(409).json(null);
      const response = await adminClient.user.getExtensionGame({userId:account}, {action:"catalog"});
      const result = directory70.safeParse((response as {catalog?:unknown}|null)?.catalog);
      // A lengthy cold verification may outlive logout or revocation.
      if (result.success && result.data.items.length &&
          (!await panelCapabilities.can(PANEL_CAPABILITY.extensionCatalog) ||
            !await pluginSessionValid(req, account, adminClient, sessionStore))) return res.status(409).json(null);
      return res.json(result.success ? result.data : empty);
    } catch { return res.status(503).json(null); }
  });

  router.post("/me/extension-forms", requireSession, requireFreshSession,
    formsHandler80(adminClient, sessionStore, async (workflow) => await pluginEnabled() &&
      await panelCapabilities.can(PANEL_CAPABILITY.extensionForms) &&
      (!workflow || await panelCapabilities.can(PANEL_CAPABILITY.extensionSdk90))));

  router.post("/me/extension-game", requireSession, requireFreshSession, async (req: AuthRequest, res) => {
    res.set("Cache-Control", "private, no-store");
    const input = input35.safeParse(req.body);
    if (!input.success) return res.status(400).json(null);
    try {
      if (!adminClient || !await panelCapabilities.can(PANEL_CAPABILITY.extensionCards)) return res.json(null);
      const identity = resolveUserIdentity(req);
      // Another tab can switch the cookie while this screen still shows the
      // previous player. Pin both reads and commands to the authenticated ID.
      const { accountId, ...command } = input.data;
      if (command.action === "open" && !await panelCapabilities.can(PANEL_CAPABILITY.extensionCatalog)) return res.json(null);
      const userId = identity.userId ?? (identity.telegramId
        ? await legacyGameAccount(adminClient.user.getSession({ telegramId: identity.telegramId }))
        : undefined);
      if (!userId || accountId !== userId) return res.status(409).json(null);
      const result = await readGame35(adminClient.user.getExtensionGame({ userId }, command));
      if (result?.games.some(game => game.sdk70
        ? command.action === "list" || game.id !== command.id || game.revision !== command.revision
        : command.action === "open")) return res.json(null);
      // A list or move response can include an approved program, private
      // progress or a charge challenge. Drop it if the account changed.
      if (result && (!await pluginEnabled() || !await pluginSessionValid(req, userId, adminClient, sessionStore))) {
        return res.status(409).json(null);
      }
      return res.json(result);
    } catch { return res.status(503).json(null); }
  });

  router.post("/me/extension-compute", requireSession, async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const input = extensionComputeInput.safeParse(req.body);
    try {
      if (!input.success || !adminClient || !(await panelCapabilities.can(PANEL_CAPABILITY.extensionCards))) {
        return res.json(null);
      }
      return res.json(await readExtensionCompute(adminClient.user.getExtensionCompute(input.data), input.data.revision));
    } catch {
      return res.json(null);
    }
  });

  router.post("/me/extension-flow", requireSession, async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const input = extensionFlowInput.safeParse(req.body);
    try {
      if (!input.success || !adminClient || !(await panelCapabilities.can(PANEL_CAPABILITY.extensionCards))) {
        return res.json(null);
      }
      return res.json(await readExtensionFlow(adminClient.user.getExtensionFlow(input.data), input.data.path.length));
    } catch {
      return res.json(null);
    }
  });

  router.get("/me/extension-points", requireSession, async (req: AuthRequest, res) => {
    res.set("Cache-Control", "private, no-store");
    try {
      if (!adminClient || !(await panelCapabilities.can(PANEL_CAPABILITY.extensionCards))) return res.json(null);
      const identity = resolveUserIdentity(req);
      return res.json(await readExtensionPoints(adminClient.user.getExtensionPoints(identity), identity.userId));
    } catch {
      return res.json(null);
    }
  });

  // GET /api/v1/session
  //
  // Session probe used by the SPA on every load (and the login screen). It
  // resolves the current session when present, but for an unauthenticated
  // caller it returns `200 → null` instead of `401` — the absence of a
  // session is an expected state here, not an error, and a 401 would show up
  // as a red console error on the sign-in page.
  router.get("/session", optionalSession, async (req: AuthRequest, res) => {
    if (!hasUserIdentity(req)) {
      res.json(null);
      return;
    }
    try {
      const session = await adminClient?.user.getSession(resolveUserIdentity(req));
      res.json(session ?? req.session ?? null);
    } catch (error: unknown) {
      // Preserve the probe's deliberate 200 -> null contract, but first
      // remove the stale CUID so later protected requests cannot keep using
      // an authenticated cookie for an account that has been deleted.
      if (await invalidateStaleUserSession(req, error)) {
        res.json(null);
        return;
      }
      res.json(req.session ?? null);
    }
  });

  router.get("/session/avatar", requireSession, async (req: AuthRequest, res) => {
    res.set("Cache-Control", "private, no-store");
    if (!adminClient) return res.sendStatus(503);
    try {
      const avatar = await adminClient.user.getAvatar(resolveUserIdentity(req), req.query.full === "1");
      return res.json(avatar);
    } catch (error) {
      return sendSafeError(req, res, error, 502, "Photo unavailable", "session/avatar");
    }
  });

  router.patch("/session/avatar", requireSession, requireFreshSession, async (req: AuthRequest, res) => {
    res.set("Cache-Control", "private, no-store");
    if (!adminClient) return res.sendStatus(503);
    const image: unknown = req.body?.image;
    if (image !== null && (typeof image !== "string" || !image || image.length > 900_000)) {
      return res.sendStatus(400);
    }
    try {
      return res.json(await adminClient.user.saveAvatar(resolveUserIdentity(req), image));
    } catch (error) {
      return sendSafeError(req, res, error, 502, "Photo update failed", "session/avatar");
    }
  });

  // PATCH /api/v1/session/rules-acceptance
  router.patch(
    "/session/rules-acceptance",
    requireSession,
    async (req: AuthRequest, res) => {
      try {
        const result = await adminClient?.user.acceptRules(resolveUserIdentity(req));
        res.json(result ?? { ok: true });
      } catch (e: unknown) {
        sendSafeError(req, res, e, 500, "Failed to accept rules", "session/rules-acceptance");
      }
    },
  );

  // PATCH /api/v1/session/onboarding — persist tour state. Body `{ completed }`.
  router.patch(
    "/session/onboarding",
    requireSession,
    async (req: AuthRequest, res) => {
      try {
        const completed = (req.body as { completed?: boolean })?.completed !== false;
        const result = await adminClient?.user.setOnboarding(
          resolveUserIdentity(req),
          completed,
        );
        res.json(result ?? { ok: true });
      } catch (e: unknown) {
        sendSafeError(req, res, e, 500, "Failed to save onboarding state", "session/onboarding");
      }
    },
  );

  // POST /api/v1/surface/seen — the cabinet reports which surface it's running
  // on (tma / pwa / browser) + form factor + os, once per session. Effects:
  // (1) when standalone PWA, upgrade the session to the 30-day window; (2)
  // persist the surface snapshot + PWA-install milestone on the rezeis user
  // record for usage analytics. Best-effort: a failed persist never breaks the
  // session or cabinet. Body: `{ surface, formFactor, os }`.
  router.post("/surface/seen", requireSession, async (req: AuthRequest, res) => {
    const body = (req.body ?? {}) as { surface?: unknown; formFactor?: unknown; os?: unknown };
    const surface =
      body.surface === "tma" || body.surface === "pwa" || body.surface === "browser"
        ? body.surface
        : "browser";
    const formFactor =
      body.formFactor === "mobile" || body.formFactor === "tablet" || body.formFactor === "desktop"
        ? body.formFactor
        : "desktop";
    const os =
      typeof body.os === "string" &&
      ["ios", "android", "windows", "macos", "linux", "other"].includes(body.os)
        ? body.os
        : "other";
    // Only an installed PWA gets the long-lived 30-day session.
    if (surface === "pwa") {
      try {
        await req.markSessionStandalone(os);
      } catch (err: unknown) {
        // Best-effort — fall through to persist + ack, because failing the
        // request would cost the user the cabinet over a session-window
        // upgrade. But this one is not analytics: silently not upgrading is
        // experienced as being logged out of an installed PWA days early, for
        // no reason the user or we can see. Log it for the same reason as the
        // persist below — an outage here is otherwise indistinguishable from
        // normal operation.
        getRequestLogger(req).warn(
          { err: describeUpstreamError(err).message, os },
          "surface/seen: standalone session upgrade failed",
        );
      }
    }
    try {
      await adminClient?.user.recordSurfaceSeen(resolveUserIdentity(req), {
        surface,
        formFactor,
        os,
        // Only the edge can see it — the panel's own peer on a split
        // deployment is this service. Whether it is recorded at all is the
        // panel's call: on a VPN product most sightings are our own exit
        // nodes and are refused.
        clientIp: resolveClientIp(req),
      });
    } catch (err: unknown) {
      // The cabinet must never break on this, so the response stays a 200 —
      // that half of the original comment is right. What was wrong was
      // discarding the error: a TOTAL loss of usage analytics then looks
      // exactly like normal operation.
      //
      // And this endpoint fails all-or-nothing. rezeis-admin validates the body
      // with a global `ValidationPipe({ whitelist: true,
      // forbidNonWhitelisted: true })` against a closed-allowlist DTO
      // (`internal-surface-seen.dto.ts`), so an undeclared field is a hard 400,
      // not a silent strip — shipping a new field from here before the admin
      // DTO accepts it stops `surface`, `formFactor` AND `os` together. Getting
      // that deploy order wrong must not be invisible.
      //
      // `describeUpstreamError` yields the typed upstream body or the plain
      // message; the request logger's redaction (`infrastructure/logger`)
      // covers headers and credential fields, and nothing here stringifies the
      // request, so neither is defeated.
      getRequestLogger(req).warn(
        { err: describeUpstreamError(err).message, surface, formFactor, os },
        "surface/seen: usage analytics persist failed",
      );
    }
    res.json({ ok: true });
  });

  // GET /api/v1/platform-policy
  //
  // From the process's `PolicyCache`, the one the access-mode middleware and
  // the channel gate read (W8 report D4). It used to ask the panel on every
  // cabinet load — ten seconds on a hanging panel, and another ten on the SPA's
  // retry — and to answer `{}` on any failure, which the cabinet reads as
  // PUBLIC with recovery off: an outage silently dropped the operator's access
  // mode. Now a failure answers the last known policy, from memory or from the
  // copy in Redis; with none ever known, 503 — never an invented policy. Not
  // cached by the browser: React Query already keeps it a minute.
  router.get("/platform-policy", async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const policy = await getPolicyCache(adminClient).get();
    if (policy._isFallback === true) {
      res.status(503).json({ message: "Platform policy unavailable" });
      return;
    }
    // Not the panel's field: THIS panel's capability, which the recovery screen
    // gates on. `true` only when the panel announced it in the version poll; a
    // panel that said nothing, a poll that never answered and no Redis all read
    // `false`, and the cabinet keeps the screen that asks for the link.
    const subscriptionRecoveryByLogin = await panelCapabilities.can(PANEL_CAPABILITY.loginRecovery);
    res.json({ ...policy, subscriptionRecoveryByLogin });
  });

  // GET /api/v1/me — full profile (same data as /session)
  router.get("/me", requireSession, async (req: AuthRequest, res) => {
    try {
      const session = await adminClient?.user.getSession(resolveUserIdentity(req));
      res.json(session ?? req.session ?? null);
    } catch (error: unknown) {
      if (await invalidateStaleUserSession(req, error)) {
        res.json(null);
        return;
      }
      res.json(req.session ?? null);
    }
  });

  // PATCH /api/v1/me/profile is gone. The owner decided the subscriber's name
  // stays Telegram-set: it is written on the panel's own `User` row from the
  // Telegram profile (or the login) and is read-only in the cabinet.

  // PATCH /api/v1/me/theme-mode — the subscriber's own light/dark choice.
  //
  // It lived in `localStorage` only, so a second device (or another browser)
  // went back to the operator's default while the chosen LANGUAGE already
  // followed the account. The cabinet keeps its per-browser copy too; this is
  // the account-side record an older panel simply ignores.
  router.patch("/me/theme-mode", requireSession, async (req: AuthRequest, res) => {
    try {
      const mode = (req.body as { themeMode?: unknown } | undefined)?.themeMode;
      if (mode !== "light" && mode !== "dark") {
        res.status(400).json({ message: "themeMode must be light or dark" });
        return;
      }
      const result = await adminClient?.user.updateThemeMode(resolveUserIdentity(req), mode);
      res.json(result ?? { ok: true });
    } catch (e: unknown) {
      sendSafeError(req, res, e, 500, "Failed to update the theme mode", "me/theme-mode");
    }
  });

  // PATCH /api/v1/me/password is gone. It set a password with no proof — no
  // current password, no reset link, no sign-out of the other sessions — and
  // the panel route behind it refused every call it ever made (400: no login),
  // so nothing used it. A password changes on `/auth/change-password`, is set
  // for the first time on `/auth/first-password`, and is reset by a link.

  // POST /api/v1/me/email/challenge — send email OTP
  router.post(
    "/me/email/challenge",
    requireSession,
    requireFreshSession,
    async (req: AuthRequest, res) => {
      try {
        const { email } = (req.body ?? {}) as Record<string, unknown>;
        if (!email) {
          res.status(400).json({ message: "email is required" });
          return;
        }
        await adminClient?.user.issueEmailVerificationChallenge(
          resolveUserIdentity(req),
          String(email),
        );
        res.status(204).end();
      } catch (e: unknown) {
        sendSafeError(req, res, e, 500, "Failed to send verification code", "me/email/challenge");
      }
    },
  );

  // PATCH /api/v1/me/email/verify — complete email verification
  router.patch(
    "/me/email/verify",
    requireSession,
    requireFreshSession,
    async (req: AuthRequest, res) => {
      try {
        const { code } = (req.body ?? {}) as Record<string, unknown>;
        if (!code) {
          res.status(400).json({ message: "code is required" });
          return;
        }
        const result = await adminClient?.user.completeEmailVerification(
          resolveUserIdentity(req),
          String(code),
        );
        res.json(result ?? { ok: true });
      } catch (e: unknown) {
        sendSafeError(req, res, e, 401, "Email verification failed", "me/email/verify");
      }
    },
  );

  // PATCH /api/v1/me/link-prompt-snooze
  router.patch(
    "/me/link-prompt-snooze",
    requireSession,
    async (req: AuthRequest, res) => {
      try {
        const result = await adminClient?.user.snoozeWebAccountLinkPrompt(
          resolveUserIdentity(req),
        );
        res.json(result ?? { ok: true });
      } catch (e: unknown) {
        sendSafeError(req, res, e, 500, "Failed to snooze link prompt", "me/link-prompt-snooze");
      }
    },
  );

  // GET /api/v1/config — public bot/app config
  router.get("/config", async (_req, res) => {
    // The bot username is a reiwa-side env (`BOT_USERNAME`), not part of the
    // rezeis branding payload. Merge it in so the SPA can build correct
    // `t.me/<bot>?start=<ref>` referral links instead of falling back to a
    // hardcoded placeholder.
    const botUsername = deps.config.BOT_USERNAME ?? null;
    try {
      const botConfig = await adminClient?.branding.getPublicConfig();
      const base = (botConfig ?? {}) as Record<string, unknown>;
      res.json({ ...base, botUsername });
    } catch {
      res.json({ botUsername });
    }
  });

  // PATCH /api/v1/me/language — update user language
  router.patch(
    "/me/language",
    requireSession,
    async (req: AuthRequest, res) => {
      try {
        const { language } = (req.body ?? {}) as Record<string, unknown>;
        if (!language) {
          res.status(400).json({ message: "language is required" });
          return;
        }
        const result = await adminClient?.user.updateLanguage(
          resolveUserIdentity(req),
          String(language),
        );
        res.json(result ?? { ok: true });
      } catch (e: unknown) {
        sendSafeError(req, res, e, 500, "Failed to update language", "me/language");
      }
    },
  );

  return router;
}
