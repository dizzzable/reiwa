/**
 * Profile namespace — language and the email-verification flow. A password
 * changes through `auth.changePasswordAuth` (`/auth/change-password`); the old
 * `PATCH /me/password` asked for no proof and is gone. The subscriber's name is
 * read-only: the owner decided it stays Telegram-set.
 */
import { apiClient } from "./transport.js";

export const updateLanguage = (language: string) =>
  apiClient.patch("/me/language", { language }).then((r) => r.data);

/**
 * The account-side light/dark choice. The brand provider keeps its per-browser
 * copy as the fast path; this makes the choice follow the account to a second
 * device, the way the language already does.
 */
export const updateThemeMode = (themeMode: "light" | "dark") =>
  apiClient.patch("/me/theme-mode", { themeMode }).then((r) => r.data);

export const requestEmailVerification = (email: string) =>
  apiClient.post("/me/email/challenge", { email }).then((r) => r.data);

export const completeEmailVerification = (code: string) =>
  apiClient.patch("/me/email/verify", { code }).then((r) => r.data);
