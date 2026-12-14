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

type ProfileBlock =
  | { type: "metric"; label: LocalizedText; value: LocalizedText }
  | { type: "progress"; label: LocalizedText; percent: number }
  | { type: "list"; items: LocalizedText[] }
  | { type: "details"; label: LocalizedText; body: LocalizedText };

function displayBlock(block: unknown): block is ProfileBlock {
  if (!block || typeof block !== "object" || !("type" in block)) return false;
  if (block.type === "list") {
    return "items" in block && Array.isArray(block.items) &&
      block.items.length > 0 && block.items.length <= 5 && block.items.every(localized);
  }
  if (!("label" in block) || !localized(block.label)) return false;
  switch (block.type) {
    case "metric": return "value" in block && localized(block.value);
    case "details": return "body" in block && localized(block.body);
    case "progress": return "percent" in block && typeof block.percent === "number" &&
      Number.isInteger(block.percent) && block.percent >= 0 && block.percent <= 100;
    default: return false;
  }
}

interface NoticePage {
  title: LocalizedText;
  label: LocalizedText;
  message: LocalizedText;
  blocks?: ProfileBlock[];
  image?: { alt: LocalizedText; png: string };
  code?: string;
}

function displayBlocks(value: unknown): value is ProfileBlock[] | undefined {
  return value === undefined || (Array.isArray(value) && value.length > 0 && value.length <= 4 && value.every(displayBlock));
}

function displayPage(value: unknown): value is NoticePage {
  if (!value || typeof value !== "object") return false;
  const page = value as Record<string, unknown>;
  const image = page["image"];
  const code = page["code"];
  return localized(page["title"]) && localized(page["message"]) && localized(page["label"]) &&
    displayBlocks(page["blocks"]) &&
    (code === undefined || (typeof code === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/.test(code))) &&
    (image === undefined || (!!image && typeof image === "object" && "alt" in image && localized(image.alt) &&
      "png" in image && typeof image.png === "string" && image.png.length >= 80 &&
      image.png.length <= 4096 && /^iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/.test(image.png)));
}

const actionNames = ["quests", "plans", "exchange"] as const;
type NoticeAction = typeof actionNames[number];

function displayActions(value: unknown): value is NoticeAction[] | undefined {
  return value === undefined || (Array.isArray(value) && value.length > 0 && value.length <= actionNames.length &&
    new Set(value).size === value.length && value.every(item => actionNames.includes(item)));
}

export interface ProfileNotice {
  actions?: NoticeAction[];
  pointsGoal?: { target: number; below: LocalizedText; reached: LocalizedText };
  page?: NoticePage;
  blocks?: ProfileBlock[];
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
    localized(card.title) && localized(card.message) && displayActions(card.actions) &&
    (card.pointsGoal === undefined || (Number.isInteger(card.pointsGoal?.target) &&
      card.pointsGoal.target >= 1 && card.pointsGoal.target <= 1_000_000 &&
      localized(card.pointsGoal.below) && localized(card.pointsGoal.reached))) &&
    displayBlocks(card.blocks) && (card.page === undefined || displayPage(card.page)));
}

export async function getExtensionPoints(accountId: string, signal: AbortSignal) {
  const { data } = await apiClient.get<unknown>("/me/extension-points", { signal, timeout: 5000 });
  if (!data || typeof data !== "object" || !("accountId" in data) || data.accountId !== accountId ||
    !("points" in data) || typeof data.points !== "number" || !Number.isSafeInteger(data.points) ||
    !("ids" in data) || !Array.isArray(data.ids) || data.ids.length > 4 ||
    !data.ids.every(id => typeof id === "string")) return null;
  return { points: data.points, ids: data.ids as string[] };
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
