/**
 * THE CLEAR TEXT ON THE WIRE (owner, 04.12.2026, from the fork's report).
 *
 * The cabinet used to send `sha256(password)` and nothing else, which made a
 * captured request a password. The routes forward the password now, with the
 * digest beside it for the accounts that have not been through the new path —
 * and a cabinet older than the change, which sends only the digest, keeps its
 * old meaning:
 *
 *   - `{ username, password, passwordHash }` → the panel gets
 *     `(login, password, digest)` and retires the digest;
 *   - `{ username, passwordHash }`           → `(login, digest, undefined)` — a
 *     digest standing in for the text, with no pair claimed;
 *   - neither                               → 400 here, before the panel is
 *     called at all.
 *
 * The admin client is faked through the namespace methods the routes call, typed
 * by the real namespace, so a renamed or reshaped method fails to compile.
 * Socket-free for the reason `socketless-request.ts` gives.
 */
import express from 'express';
import cookieParser from 'cookie-parser';
import { describe, expect, it, vi } from 'vitest';

import type { AdminClient } from '../../src/lib/admin-client.js';
import type { ReiwaConfig } from '../../src/config.js';
import type { WebSessionStore } from '../../src/infrastructure/redis/session.js';
import type { WebAuthNamespace } from '../../src/infrastructure/admin-client/namespaces/web-auth.js';
import { createAuthRouter } from '../../src/api/routes/auth.js';
import { sendSocketless, type SocketlessResponse } from './socketless-request.js';

type SignInWebAuth = Pick<
  WebAuthNamespace,
  'login' | 'telegramClaim' | 'changePassword' | 'sessionsState' | 'sendFirstPasswordLink'
>;

const PASSWORD = 'Correct-Horse-9';
const DIGEST = 'a'.repeat(64);
const USER = 'user-1';

let address = 0;
function nextAddress(): string {
  address += 1;
  return `203.0.113.${address % 250}`;
}

const LOGIN_OK = {
  userId: USER,
  requiresPasswordChange: false,
  telegramLinked: false,
  emailVerified: true,
} as const;

function buildApp(webAuth: Partial<SignInWebAuth>) {
  const unexpected = (name: string) => async () => {
    throw new Error(`the route called ${name}, which this case did not expect`);
  };
  const namespace: SignInWebAuth = {
    login: webAuth.login ?? unexpected('login'),
    telegramClaim: webAuth.telegramClaim ?? unexpected('telegramClaim'),
    changePassword: webAuth.changePassword ?? unexpected('changePassword'),
    // The fresh-session check runs before a credential change; an ordinary
    // session is one the panel never revoked.
    sessionsState: webAuth.sessionsState ?? (async () => ({ sessionsRevokedAt: null })),
    sendFirstPasswordLink: webAuth.sendFirstPasswordLink ?? unexpected('sendFirstPasswordLink'),
  };
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json());
  app.use(cookieParser());
  app.use((req, _res, next) => {
    // A signed-in browser, for the routes that need one. The change-password
    // route only reads the session's user id, and mints a fresh session after
    // the panel signs the old ones out.
    req.webSession = { userId: USER, telegramId: null } as never;
    req.webSessionId = 'session-1';
    req.createWebSession = vi.fn(async () => 'session-2');
    req.renewWebSession = vi.fn(async () => 'session-2');
    req.destroyWebSession = vi.fn(async () => undefined);
    next();
  });
  app.use(
    '/api/v1',
    createAuthRouter({
      adminClient: { webAuth: namespace } as unknown as AdminClient,
      sessionStore: null,
      webSessionStore: {
        getRedis: () => ({
          get: async () => null,
          set: async () => 'OK',
          eval: async () => [1, 60],
        }),
      } as unknown as WebSessionStore,
      config: { NODE_ENV: 'test', REIWA_DOMAIN: 'cabinet.example.com' } as unknown as ReiwaConfig,
    }),
  );
  return app;
}

function post(app: express.Express, url: string, body: unknown): Promise<SocketlessResponse> {
  return sendSocketless(app, {
    method: 'POST',
    url,
    body,
    headers: { 'x-forwarded-for': nextAddress() },
  });
}

describe('a sign-in carries the password and, beside it, the old digest', () => {
  it('forwards both, in that order, for the panel to verify and retire the digest', async () => {
    const login = vi.fn(async () => LOGIN_OK);
    const app = buildApp({ login });

    const response = await post(app, '/api/v1/auth/login', {
      username: 'alice',
      password: PASSWORD,
      passwordHash: DIGEST,
    });

    expect(response.status).toBe(200);
    expect(login).toHaveBeenCalledWith('alice', PASSWORD, DIGEST);
  });

  it('forwards a cabinet older than the change as it always was — the digest alone', async () => {
    const login = vi.fn(async () => LOGIN_OK);
    const app = buildApp({ login });

    const response = await post(app, '/api/v1/auth/login', { username: 'alice', passwordHash: DIGEST });

    expect(response.status).toBe(200);
    // The digest stands in for the text; no pair is claimed beside it, so the
    // panel neither needs nor trusts a fallback for it.
    expect(login).toHaveBeenCalledWith('alice', DIGEST, undefined);
  });

  it('refuses a body with neither, before the panel is asked anything', async () => {
    const login = vi.fn(async () => LOGIN_OK);
    const app = buildApp({ login });

    const response = await post(app, '/api/v1/auth/login', { username: 'alice' });

    expect(response.status).toBe(400);
    expect(login).not.toHaveBeenCalled();
  });
});

describe('a password change carries both passwords, and the current one’s digest', () => {
  it('forwards the clear texts, and the digest beside the current one only', async () => {
    const changePassword = vi.fn(async () => ({ success: true, sessionsRevokedAt: new Date().toISOString() }));
    const app = buildApp({ changePassword });

    const response = await post(app, '/api/v1/auth/change-password', {
      currentPassword: 'old-password-1',
      currentPasswordHash: DIGEST,
      newPassword: PASSWORD,
    });

    expect(response.status).toBe(200);
    expect(changePassword).toHaveBeenCalledWith(USER, 'old-password-1', PASSWORD, DIGEST);
  });

  it('forwards a cabinet older than the change as it always was — digests only', async () => {
    const changePassword = vi.fn(async () => ({ success: true, sessionsRevokedAt: new Date().toISOString() }));
    const app = buildApp({ changePassword });

    const response = await post(app, '/api/v1/auth/change-password', {
      currentPasswordHash: 'b'.repeat(64),
      newPasswordHash: 'c'.repeat(64),
    });

    expect(response.status).toBe(200);
    expect(changePassword).toHaveBeenCalledWith(USER, 'b'.repeat(64), 'c'.repeat(64), undefined);
  });

  it('refuses a body with no new password at all', async () => {
    const changePassword = vi.fn(async () => ({ success: true }));
    const app = buildApp({ changePassword });

    const response = await post(app, '/api/v1/auth/change-password', {
      currentPassword: 'old-password-1',
    });

    expect(response.status).toBe(400);
    expect(changePassword).not.toHaveBeenCalled();
  });
});
