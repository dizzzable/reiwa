/**
 * User namespace — bootstrap / session / language / rules acceptance
 * and the side-channel endpoints under `/user/session/*` (web-account
 * link prompt snooze, email-verification challenge etc.).
 *
 * `bootstrap()` is the gate the bot walks every user through on
 * `/start`: any other namespace assumes the user already exists in
 * rezeis-admin's DB.
 */
import type { AdminTransport } from '../transport.js';

export interface BootstrapUserInput {
  readonly telegramId: string;
  readonly username?: string;
  readonly name: string;
  readonly language?: string;
  /**
   * Referral token from a `t.me/<bot>?start=ref_<token>` deep-link.
   * rezeis binds it to the inviter only on a brand-new bootstrap.
   */
  readonly referralCode?: string;
}

/**
 * Caller identity for user-scoped reads/writes. Exactly one of
 * `userId` (reiwa_id CUID — works for web-first users with no Telegram)
 * or `telegramId` is used; `userId` wins when both are present. rezeis'
 * internal endpoints accept either.
 */
export interface UserIdentity {
  readonly userId?: string;
  readonly telegramId?: string;
}

/**
 * Build the `?userId=…` / `?telegramId=…` query string for the rezeis
 * internal user endpoints from a polymorphic identity. Prefers reiwa_id.
 */
function identityQuery(identity: UserIdentity): string {
  if (typeof identity.userId === 'string' && identity.userId.length > 0) {
    return `userId=${encodeURIComponent(identity.userId)}`;
  }
  if (typeof identity.telegramId === 'string' && identity.telegramId.length > 0) {
    return `telegramId=${encodeURIComponent(identity.telegramId)}`;
  }
  throw new Error('UserNamespace: a userId or telegramId is required');
}

/** Body identity fields for PATCH/POST endpoints (rezeis accepts either). */
function identityBody(identity: UserIdentity): Record<string, string> {
  if (typeof identity.userId === 'string' && identity.userId.length > 0) {
    return { userId: identity.userId };
  }
  if (typeof identity.telegramId === 'string' && identity.telegramId.length > 0) {
    return { telegramId: identity.telegramId };
  }
  throw new Error('UserNamespace: a userId or telegramId is required');
}

export class UserNamespace {
  constructor(private readonly transport: AdminTransport) {}

  getExtensionTabs(identity: UserIdentity, answer?: {
    id: string; accountId: string; revision: number; step: number; choice: number;
  } | {
    id: string; accountId: string; revision: number;
    event: { sequence: number; page: number; item: number; value?: number };
  }): Promise<unknown> {
    return this.transport.request('POST', '/api/internal/extensions/tabs', { identity: identityBody(identity), answer });
  }

  getExtensionPoints(identity: UserIdentity): Promise<unknown> {
    return this.transport.request('POST', '/api/internal/extensions/profile/points', identityBody(identity));
  }

  getExtensionGame(identity: UserIdentity, input: unknown): Promise<unknown> {
    return this.transport.request('POST', '/api/internal/extensions/profile/game', { identity: identityBody(identity), input });
  }

  callExtensionPlatform(identity: UserIdentity, input: unknown): Promise<unknown> {
    return this.transport.request('POST', '/api/internal/extensions/profile/platform', { identity: identityBody(identity), input });
  }

  getExtensionCompute(input: { id: string; revision: number; inputs: number[] }): Promise<unknown> {
    return this.transport.request('POST', '/api/internal/extensions/profile/compute', input);
  }

  getExtensionFlow(input: { id: string; revision: number; path: number[] }): Promise<unknown> {
    return this.transport.request('POST', '/api/internal/extensions/profile/flow', input);
  }

  getExtensionAsset(asset: { id?: string; sha256?: string; slot: string; revision: number; path: string }, identity?: UserIdentity): Promise<unknown> {
    return this.transport.request('POST', '/api/internal/extensions/asset', {
      ...asset, ...(identity ? { identity: identityBody(identity) } : {}),
    });
  }

  getExtensionPlacement(slot: string): Promise<unknown> {
    return this.transport.request('GET', '/api/internal/extensions/placements/' + encodeURIComponent(slot));
  }

  getProfileNotices(): Promise<unknown> {
    return this.transport.request('GET', '/api/internal/extensions/profile');
  }

  bootstrap(data: BootstrapUserInput): Promise<unknown> {
    return this.transport.request('POST', '/api/internal/user/bootstrap', data);
  }

  /**
   * Lightweight existence probe: returns `{ exists }` without creating
   * any DB row. Used by the bot before `bootstrap()` to detect a
   * brand-new Telegram user under platform `INVITED` / `REG_BLOCKED`
   * mode (so the bot shows a banner instead of bootstrapping the user).
   */
  /**
   * `createdAt` (ISO) is the account's creation — what «Проверять только
   * новых» compares. Absent from a panel that predates it, which reads as
   * «cannot date this account» and asks it as usual.
   */
  exists(identity: UserIdentity): Promise<{ exists: boolean; createdAt?: string | null }> {
    return this.transport.request<{ exists: boolean; createdAt?: string | null }>(
      'GET',
      `/api/internal/user/exists?${identityQuery(identity)}`,
    );
  }

  /**
   * Reports the browser device signals the cabinet computed.
   *
   * Takes a bare `userId` rather than a `UserIdentity`, and that is the whole
   * contract: the upstream keys observations on the canonical reiwa_id, and a
   * Telegram-only caller has no observation to make — the bot surface already
   * has a Telegram id to refuse, which is a far stronger signal than anything
   * a browser can derive.
   *
   * The answer carries nothing. It is `{ ok: true }` whether the signals were
   * stored, rejected, or matched a machine belonging to a blocked account and
   * marked this one for an operator — a distinguishable answer would let
   * somebody probe which signal identifies them.
   */
  reportDeviceSignals(input: {
    readonly userId: string;
    readonly installId?: string | null;
    readonly deviceHash?: string | null;
  }): Promise<{ ok: boolean }> {
    return this.transport.request<{ ok: boolean }>(
      'POST',
      '/api/internal/user/device-signals',
      input,
    );
  }

  getSession(identity: UserIdentity): Promise<unknown> {
    return this.transport.request(
      'GET',
      `/api/internal/user/session?${identityQuery(identity)}`,
    );
  }

  updateLanguage(identity: UserIdentity, language: string): Promise<unknown> {
    return this.transport.request('PATCH', '/api/internal/user/language', {
      ...identityBody(identity),
      language,
    });
  }

  /**
   * The subscriber's own light/dark choice, stored on the `User` row so it
   * follows the account to another device (the cabinet keeps a per-browser copy
   * as well — `PATCH /me/theme-mode`).
   */
  updateThemeMode(identity: UserIdentity, themeMode: 'light' | 'dark'): Promise<unknown> {
    return this.transport.request('PATCH', '/api/internal/user/theme-mode', {
      ...identityBody(identity),
      themeMode,
    });
  }

  acceptRules(identity: UserIdentity): Promise<unknown> {
    return this.transport.request(
      'PATCH',
      `/api/internal/user/session/rules-acceptance?${identityQuery(identity)}`,
      {},
    );
  }

  getAvatar(identity: UserIdentity, full: boolean): Promise<unknown> {
    return this.transport.request('GET', `/api/internal/user/session/avatar${full ? '/full' : ''}?${identityQuery(identity)}`);
  }

  saveAvatar(identity: UserIdentity, image: string | null): Promise<unknown> {
    return this.transport.request('PATCH', `/api/internal/user/session/avatar?${identityQuery(identity)}`, { image });
  }

  syncTelegramPhoto(identity: { telegramId: string }, photo: string | null): Promise<unknown> {
    return this.transport.request('PATCH', `/api/internal/user/session/avatar/telegram?${identityQuery(identity)}`, { photo });
  }

  setOnboarding(identity: UserIdentity, completed: boolean): Promise<unknown> {
    return this.transport.request(
      'PATCH',
      `/api/internal/user/session/onboarding?${identityQuery(identity)}`,
      { completed },
    );
  }

  snoozeWebAccountLinkPrompt(identity: UserIdentity): Promise<unknown> {
    return this.transport.request(
      'PATCH',
      `/api/internal/user/session/web-account-link-prompt-snooze?${identityQuery(identity)}`,
      {},
    );
  }

  /**
   * The `_email` parameter is intentionally ignored — the upstream
   * resolves the verification target from the user's stored web account.
   * Kept in the signature so call sites that already pass an email
   * value don't need to be touched in Wave 2.
   */
  issueEmailVerificationChallenge(identity: UserIdentity, _email: string): Promise<unknown> {
    return this.transport.request(
      'PATCH',
      '/api/internal/user/session/web-account-email-verification-challenge',
      { ...identityBody(identity) },
    );
  }

  completeEmailVerification(identity: UserIdentity, code: string): Promise<unknown> {
    return this.transport.request(
      'PATCH',
      '/api/internal/user/session/web-account-email-verification-completion',
      { ...identityBody(identity), code },
    );
  }

  /**
   * Idempotently set `User.isBotBlocked = true` for the given Telegram
   * id. Called by reiwa-bot when Telegram returns 403 on a `/notify`
   * delivery — the user has either blocked the bot or removed it from
   * the chat. Persisting the flag stops admin from continuing to push
   * notifications and excludes the user from broadcast targeting.
   */
  markBotBlocked(telegramId: string): Promise<{ ok: true }> {
    return this.transport.request<{ ok: true }>(
      'POST',
      '/api/internal/user/bot-blocked',
      { telegramId },
    );
  }

  /**
   * Record the surface the user is currently using (tma / pwa / browser) plus
   * form factor + OS, once per cabinet session. Stamps the PWA-install
   * milestone server-side and refreshes the latest-seen snapshot powering the
   * admin usage analytics.
   */
  /**
   * Reports the surface a cabinet session is running on.
   *
   * `clientIp` travels with it because only the edge can see it: on a split
   * deployment the panel's own peer is reiwa, so reading the socket there would
   * record one address for every customer in the world. Whether it is kept at
   * all is the panel's decision — on a VPN product most sightings are our own
   * exit nodes and are refused.
   */
  recordSurfaceSeen(
    identity: UserIdentity,
    input: { surface: string; formFactor: string; os: string; clientIp?: string | null },
  ): Promise<{ ok: true }> {
    return this.transport.request<{ ok: true }>(
      'POST',
      '/api/internal/user/surface-seen',
      {
        ...identityBody(identity),
        surface: input.surface,
        formFactor: input.formFactor,
        os: input.os,
        clientIp: input.clientIp ?? undefined,
      },
    );
  }
}
