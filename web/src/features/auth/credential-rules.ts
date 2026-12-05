/**
 * The rules a new login and a new password must meet in the browser — the
 * same ones `/claim`, `/finish-setup` and registration enforce, so a customer
 * who picks a login anywhere is held to one standard. The panel is the source
 * of truth (`loginPolicy`); these only save a round trip.
 *
 * ── Why the numbers are the PANEL's ─────────────────────────────────────────
 *
 * The panel accepts a login of 3–64 characters of `A-Za-z0-9._-` and a password
 * of 8–256. The cabinet used to accept 3–32, no dot, and 8–128, so it refused
 * a login the panel would take — and the claim screen's own comment calls that
 * "an EXISTING login (which may be longer / contain dots from an earlier
 * claim)", i.e. the cabinet knew about logins it could not type. A password
 * from a manager longer than 128 characters could not be set on any screen.
 * The rules live here once and the screens import them, so the next change is
 * made in one place (the BFF mirrors them in
 * `src/api/lib/credential-policy.ts`).
 *
 * Each returns the key under `claim.usernameError.*` / `claim.passwordError.*`
 * (the same names every auth screen's dictionary uses) that names the problem,
 * or `null` when the value is acceptable.
 */

/** 3–64 characters, `A-Za-z0-9._-` — the panel's `loginPolicy`. */
export const LOGIN_MIN_LENGTH = 3;
export const LOGIN_MAX_LENGTH = 64;
export const LOGIN_PATTERN = /^[a-zA-Z0-9._-]+$/;

/** 8–256 characters, no composition rules — the panel's password policy. */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 256;

export function validateLoginName(value: string): string | null {
  if (!value) return "required";
  if (value.length < LOGIN_MIN_LENGTH) return "tooShort";
  if (value.length > LOGIN_MAX_LENGTH) return "tooLong";
  if (!LOGIN_PATTERN.test(value)) return "invalidChars";
  return null;
}

export function validateNewPassword(value: string): string | null {
  if (!value) return "required";
  if (value.length < PASSWORD_MIN_LENGTH) return "tooShort";
  if (value.length > PASSWORD_MAX_LENGTH) return "tooLong";
  return null;
}
