/**
 * Profile namespace — language and the email-verification flow. A password
 * changes through `auth.changePasswordAuth` (`/auth/change-password`); the old
 * `PATCH /me/password` asked for no proof and is gone. The subscriber's name is
 * read-only: the owner decided it stays Telegram-set.
 */
import { apiClient } from "./transport.js";

interface LocalizedText {
  ru: string;
  en: string;
}

interface ProfileNotice {
  id: string;
  component: "notice";
  title: LocalizedText;
  message: LocalizedText;
  tone: "info" | "success" | "warning";
}

function localized(value: unknown): value is LocalizedText {
  return !!value && typeof value === "object" &&
    "ru" in value && typeof value.ru === "string" && "en" in value && typeof value.en === "string";
}

export async function getProfileNotices(signal: AbortSignal): Promise<ProfileNotice[]> {
  const { data } = await apiClient.get<unknown>("/me/extension-cards", { signal, timeout: 5000 });
  if (!Array.isArray(data) || data.length > 4) return [];
  return data.filter((card): card is ProfileNotice =>
    card?.component === "notice" && typeof card.id === "string" &&
    (card.tone === "info" || card.tone === "success" || card.tone === "warning") &&
    localized(card.title) && localized(card.message));
}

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
