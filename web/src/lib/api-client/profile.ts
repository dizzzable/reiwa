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

export interface ProfileTool extends Pick<ProfileNotice, "id" | "title" | "message" | "tone"> {
  component: "compute";
  revision: number;
  compute: {
    action: LocalizedText;
    inputs: { label: LocalizedText; min: number; max: number; initial: number }[];
    outputs: { label: LocalizedText; labels?: LocalizedText[] }[];
  };
}

function validTool(tool: ProfileTool["compute"]) {
  return localized(tool?.action) &&
    Array.isArray(tool.inputs) && tool.inputs.length >= 1 && tool.inputs.length <= 4 &&
    tool.inputs.every(f => localized(f?.label) && [f.min, f.initial, f.max].every(Number.isInteger) &&
      f.min >= -1_000_000 && f.min <= f.initial && f.initial <= f.max && f.max <= 1_000_000) &&
    Array.isArray(tool.outputs) && tool.outputs.length >= 1 && tool.outputs.length <= 4 &&
    tool.outputs.every(f => localized(f?.label) && (f.labels === undefined ||
      (Array.isArray(f.labels) && f.labels.length >= 2 && f.labels.length <= 8 && f.labels.every(localized))));
}

export async function getExtensionCompute({ id, revision, compute }: ProfileTool, inputs: number[], signal: AbortSignal): Promise<number[] | null> {
  const { data } = await apiClient.post<unknown>("/me/extension-compute", { id, revision, inputs }, { signal, timeout: 12000 });
  if (!data || typeof data !== "object" || !("revision" in data) || data.revision !== revision ||
      !("results" in data) || !Array.isArray(data.results) || data.results.length !== compute.outputs.length) return null;
  return data.results.every((n, i) => Number.isInteger(n) && n >= -2147483648 && n <= 2147483647 &&
    (!compute.outputs[i].labels || compute.outputs[i].labels?.[n])) ? data.results : null;
}

export interface ProfileModule extends Pick<ProfileNotice, "id" | "title" | "message" | "tone"> {
  component: "flow";
  revision: number;
  passPercent: number;
}

type FlowStep = { done: false; text: LocalizedText; choices: LocalizedText[] }
  | { done: true; score: number; total: number; passed: boolean };

export async function getExtensionFlow({ id, revision }: ProfileModule, path: number[], signal: AbortSignal): Promise<FlowStep | null> {
  const { data } = await apiClient.post<unknown>("/me/extension-flow", { id, revision, path }, { signal, timeout: 5000 });
  if (!data || typeof data !== "object" || !("done" in data)) return null;
  if (data.done === false && "text" in data && localized(data.text) && "choices" in data &&
      Array.isArray(data.choices) && data.choices.length >= 2 && data.choices.length <= 4 && data.choices.every(localized)) {
    return { done: false, text: data.text, choices: data.choices };
  }
  if (data.done === true && "total" in data && data.total === path.length && data.total > 0 &&
      "score" in data && typeof data.score === "number" && Number.isInteger(data.score) && data.score >= 0 &&
      data.score <= data.total && "passed" in data && typeof data.passed === "boolean") {
    return { done: true, score: data.score, total: data.total, passed: data.passed };
  }
  return null;
}

import type { StudioApp } from '../../features/extensions/studio'
export type HomeActions = { studio?: { app: StudioApp; key: string; id: string; revision?: number }; order: ('connect' | 'upgrade' | 'renew' | 'topUp')[]; columns: 2 | 4 }
export const runtimeSlots = {
  home: 'cabinet.dashboard', subscriptions: 'cabinet.subscription', plans: 'cabinet.plans',
  support: 'cabinet.support', referrals: 'cabinet.referrals', transactions: 'cabinet.settings.transactions',
  notifications: 'cabinet.settings.notifications', faq: 'cabinet.settings.faq', promo: 'cabinet.promo', events: 'cabinet.events',
} as const
export type PlacementNotice = ProfileNotice & { catalog?: true; replace?: true; runtime?: keyof typeof runtimeSlots; app?: StudioApp; revision?: number; home?: { cabinet?: HomeActions }; placement?: { position: 'before' | 'after'; order: number } };

// Suppress route-change bursts on older panels, not the next regular poll.
// An obsolete or cancelled request must never switch off a newer dashboard.
let placementsOffAt = -Infinity;
let placementRead = 0;
export async function getPlacementNotices(slot: string, signal: AbortSignal): Promise<PlacementNotice[] | null> {
  const age = performance.now() - placementsOffAt;
  if (age >= 0 && age < 5_000) return null;
  placementsOffAt = -Infinity;
  const read = ++placementRead;
  const { data, headers } = await apiClient.get<unknown>('/me/extension-placements/' + encodeURIComponent(slot), { signal, timeout: 3500 });
  if (headers?.['x-reiwa-placements'] === 'off') {
    if (!signal.aborted && read === placementRead) placementsOffAt = performance.now();
    return null;
  }
  if (!Array.isArray(data) || data.length > 4) return [];
  return data.filter((card): card is PlacementNotice => card?.component === 'notice' && typeof card.id === 'string' &&
    localized(card.title) && localized(card.message) && ['info', 'success', 'warning'].includes(card.tone) &&
    card.catalog === undefined &&
    (card.placement === undefined || (Number.isSafeInteger(card.placement?.order) && card.placement.order >= 0 &&
      card.placement.order <= 99 && ["before","after"].includes(card.placement.position))) &&
    (card.replace === undefined || (card.runtime !== undefined && card.replace === true)) &&
    (card.runtime === undefined || (Number.isSafeInteger(card.revision) && card.revision > 0 &&
      (typeof card.runtime === 'string' && Object.hasOwn(runtimeSlots, card.runtime) &&
        slot === runtimeSlots[card.runtime as keyof typeof runtimeSlots]))) &&
    !card.actions && !card.pointsGoal && displayBlocks(card.blocks) && (card.page === undefined || displayPage(card.page)));
}

export async function getProfileNotices(signal: AbortSignal): Promise<(ProfileNotice | ProfileModule | ProfileTool)[]> {
  const { data } = await apiClient.get<unknown>("/me/extension-cards", { signal, timeout: 5000 });
  if (!Array.isArray(data) || data.length > 4) return [];
  return data.filter((card): card is ProfileNotice | ProfileModule | ProfileTool => {
    if (typeof card?.id !== "string" || !localized(card.title) || !localized(card.message) ||
        (card.tone !== "info" && card.tone !== "success" && card.tone !== "warning")) return false;
    if (card.component === "compute") {
      return Number.isSafeInteger(card.revision) && card.revision > 0 && validTool(card.compute);
    }
    if (card.component === "flow") {
      return Number.isSafeInteger(card.revision) && card.revision > 0 &&
        Number.isInteger(card.passPercent) && card.passPercent >= 1 && card.passPercent <= 100;
    }
    return card.component === "notice" && displayActions(card.actions) &&
      (card.pointsGoal === undefined || (Number.isInteger(card.pointsGoal?.target) &&
        card.pointsGoal.target >= 1 && card.pointsGoal.target <= 1_000_000 &&
        localized(card.pointsGoal.below) && localized(card.pointsGoal.reached))) &&
      displayBlocks(card.blocks) && (card.page === undefined || displayPage(card.page));
  });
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
