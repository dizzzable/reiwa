/**
 * ONE login policy for the cabinet's own credential forms, matching the panel's
 * `modules/auth/utils/login-policy.util.ts` (3–64 characters of `A-Za-z0-9._-`)
 * and its password bounds (8–256).
 *
 * WHY THIS FILE EXISTS. The BFF used to accept 3–32 characters without a dot on
 * registration, claim and `/auth/check-username`, while the panel accepts up to
 * 64 and allows `.`. A customer whose login came from an earlier Telegram/reset
 * flow could therefore be refused by the cabinet with the panel willing to take
 * it — and the claim screen documents exactly that case. The browser
 * (`web/src/features/auth/credential-rules.ts`) mirrors these numbers; the two
 * are held together by `test/api/credential-policy.test.ts`.
 */

/** The shortest login accepted, in characters. */
export const LOGIN_MIN_LENGTH = 3;
/** The longest login accepted, in characters. The panel's cap. */
export const LOGIN_MAX_LENGTH = 64;
/** The characters a login may consist of. */
export const LOGIN_PATTERN = /^[a-zA-Z0-9._-]+$/;

/** The shortest new password accepted. */
export const PASSWORD_MIN_LENGTH = 8;
/** The longest new password accepted (clear text; hashes are 64 hex). */
export const PASSWORD_MAX_LENGTH = 256;

/** Why a login is unacceptable, or `null` when the shape is fine. */
export function loginProblem(value: string): "tooShort" | "tooLong" | "invalidChars" | null {
  if (value.length < LOGIN_MIN_LENGTH) return "tooShort";
  if (value.length > LOGIN_MAX_LENGTH) return "tooLong";
  if (!LOGIN_PATTERN.test(value)) return "invalidChars";
  return null;
}
