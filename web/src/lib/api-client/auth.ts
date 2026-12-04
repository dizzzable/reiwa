/**
 * Auth namespace — login, register, recovery, sign-out, password change,
 * status probe, Telegram bootstrap.
 *
 * Pure HTTP + DTO shaping; no React state. Components consume via
 * React Query.
 */
import type { LegalDocument } from "./content.js";
import { apiClient } from "./transport.js";

export type LegalDocumentKey = LegalDocument["key"];

export interface LoginRequest {
  username: string;
  /**
   * The password IN THE CLEAR (inside TLS). The digest below used to be the
   * only thing sent, which made a captured request a password; the panel now
   * verifies this and re-saves the row in the plain-text shape.
   */
  password: string;
  /**
   * `sha256(password)` — sent beside it so an account whose row still holds the
   * old, digest-derived shape signs in, and stops being openable by the digest
   * once it has been through this path.
   */
  passwordHash: string;
}

export interface LoginResponse {
  success: boolean;
  redirectUrl: string;
  requiresPasswordChange: boolean;
  suppressErrors?: boolean;
  suppressPasswordChangeRedirect?: boolean;
}

export interface RegisterResponse {
  success: boolean;
  redirectUrl: string;
}

export interface ClaimResponse {
  success: boolean;
  userId: string;
  redirectUrl: string;
}

export interface RecoverResponse {
  method: "telegram" | "email" | "none";
  message: string;
}

export interface AuthStatusResponse {
  isRegistrationEnabled: boolean;
  isAuthenticated: boolean;
  context: "tma" | "web";
}

// ── Web password change ──────────────────────────────────────────────────────
// Both passwords go in the clear (inside TLS), the old digest beside the current
// one: an account whose row still holds `scrypt(sha256(currentPassword))` gets
// through, and the panel stores the NEW one in the plain-text shape either way.
export const changePasswordAuth = (data: {
  currentPassword: string;
  currentPasswordHash: string;
  newPassword: string;
}) => apiClient.post("/auth/change-password", data).then((r) => r.data);

// ── Telegram-init-data bootstrap ─────────────────────────────────────────────
// Validates initData server-side and mints a WebSession (same model as
// web login / magic-link). Returns the redirect target; the session cookie
// is set as a side-effect, so the SPA refetches `/session` afterwards.
export const bootstrapTelegram = (initData: string) =>
  apiClient
    .post<{ ok: boolean; redirectUrl?: string }>(
      "/auth/telegram/bootstrap",
      undefined,
      { headers: { Authorization: `tma ${initData}` } },
    )
    .then((r) => r.data);

// ── Login / sign-out ─────────────────────────────────────────────────────────
export const login = (data: LoginRequest) =>
  apiClient.post<LoginResponse>("/auth/login", data).then((r) => r.data);

// Canonical logout: destroys the web session (and any legacy bot session)
// and is idempotent — it never 401s on an already-expired/absent session,
// so the user can always sign out cleanly.
export const signOut = () =>
  apiClient.post("/auth/logout").then((r) => r.data);

// ── Bot magic-link sign-in ───────────────────────────────────────────────────
//
// Reiwa-bot embeds a one-time `?signin=<token>` query parameter into
// the Cabinet URL it shows in Telegram. The SPA root page detects the
// param, calls this endpoint to exchange the token for a real
// WebSession cookie, then strips the param from the URL and routes
// the user to /dashboard.
//
// Token format: 64 hex chars (32 random bytes). Errors come back as
// 401 — caller falls through to /sign-in (with optional error hint).
export interface BotSigninResponse {
  readonly success: boolean;
  readonly redirectUrl?: string;
  readonly message?: string;
}
export const botSignin = (token: string) =>
  apiClient
    .post<BotSigninResponse>("/auth/bot-signin", { token })
    .then((r) => r.data);

export interface BrowserKeyResponse {
  /** A one-time sign-in key for this account: the same kind `botSignin` spends. */
  readonly key: string;
  readonly expiresAt: string | null;
}

/**
 * A one-time key to open this cabinet in the phone's own browser, signed in —
 * asked by the Mini App's `/open-in-browser`, for its own account only.
 *
 * Carries the tap's launch data, as `bootstrapTelegram` does: the server
 * issues the key only when the signed launch user IS this session's Telegram
 * account (409 `LAUNCH_ACCOUNT_MISMATCH` when another account's session is in
 * the app's shared cookie store).
 */
export const getBrowserKey = (initData: string) =>
  apiClient
    .post<BrowserKeyResponse>("/auth/browser-key", undefined, {
      headers: { Authorization: `tma ${initData}` },
    })
    .then((r) => r.data);

// ── Status / register / recover ──────────────────────────────────────────────
export const getAuthStatus = () =>
  apiClient.get<AuthStatusResponse>("/auth/status").then((r) => r.data);

export type RegisterUtm = {
  source?: string;
  medium?: string;
  campaign?: string;
  content?: string;
  term?: string;
  raw?: string;
};

export const registerUser = (
  username: string,
  passwordHash: string,
  checkOnly?: boolean,
  referralCode?: string,
  utm?: RegisterUtm,
  /**
   * Legal documents the applicant ticked. Travels WITH the registration, not
   * after it: the panel refuses before creating anything, so a decline leaves
   * no account to delete and no half-registered state to clean up.
   */
  acceptedLegalDocuments?: readonly LegalDocumentKey[],
  /**
   * The address the form also asks for when the panel's `emailRegistration`
   * switch is on. Sent beside the login: the account keeps the chosen login and
   * gains the address, which then works as a sign-in identifier.
   */
  email?: string,
) =>
  apiClient
    .post<RegisterResponse>("/auth/register", {
      username,
      ...(email ? { email } : {}),
      passwordHash,
      ...(checkOnly ? { checkOnly: true } : {}),
      ...(referralCode ? { referralCode } : {}),
      ...(utm ? { utm } : {}),
      ...(acceptedLegalDocuments && acceptedLegalDocuments.length > 0
        ? { acceptedLegalDocuments }
        : {}),
    })
    .then((r) => r.data);

/**
 * Non-mutating username availability probe. Unlike the old approach
 * (a real `registerUser` with a dummy hash, which created junk accounts
 * and burned the 3/h register limit), this hits a read-only endpoint.
 */
export const checkUsername = (username: string) =>
  apiClient
    .post<{ available: boolean }>("/auth/check-username", { username })
    .then((r) => r.data);

export const recoverPassword = (username: string) =>
  apiClient
    .post<RecoverResponse>("/auth/recover", { username })
    .then((r) => r.data);

// ── Claim (mandatory first-entry onboarding) ─────────────────────────────────
//
// A Telegram-first user (authenticated via Mini App bootstrap / magic-link
// into a WebSession) sets login + password so they can also reach their
// account from a browser. The reiwa BFF takes the userId from the server-side
// WebSession, NEVER the body, so this can only attach credentials to the
// caller's own account. 409 = login taken / already claimed; 400 = invalid.
export const claimAccount = (username: string, passwordHash: string) =>
  apiClient
    .post<ClaimResponse>("/auth/claim", { username, passwordHash })
    .then((r) => r.data);

// ── Link an EXISTING web account from the Mini App ───────────────────────────
//
// "I already have an account" flow on the claim screen. The user proves control
// of their Telegram id via signed `initData` (sent in the Authorization header,
// same as bootstrap) AND ownership of their existing web account via login +
// password. rezeis binds the Telegram id to that account when safe and the BFF
// re-mints the WebSession as the existing account. Typed refusals come back as
// 409 with a `code` (`NEEDS_ADMIN_MERGE` / `WEB_ACCOUNT_HAS_OTHER_TELEGRAM`);
// bad credentials as 401.
export interface LinkExistingResponse {
  readonly ok: boolean;
  readonly status: "linked" | "already_linked";
  readonly redirectUrl: string;
}
export const linkExistingAccount = (
  initData: string,
  username: string,
  password: string,
  passwordHash: string,
) =>
  apiClient
    .post<LinkExistingResponse>(
      "/auth/telegram/link-existing",
      { username, password, passwordHash },
      { headers: { Authorization: `tma ${initData}` } },
    )
    .then((r) => r.data);
