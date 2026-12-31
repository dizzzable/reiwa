// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import BusinessGames from "../src/features/extensions/business-games";
import { apiClient } from "../src/lib/api-client/transport";
import type { Game } from "../src/lib/api-client/extension-game";

const context = vi.hoisted(() => ({ account: "player", blocked: false, language: "ru", restricted: false, purchasesBlocked: false }));
vi.mock("@/hooks/use-session", () => ({
  SESSION_QUERY_KEY: ["session"],
  useSession: () => ({ session: context.account ? { id: context.account, isBlocked: context.blocked } : null }),
}));
vi.mock("@/lib/use-access-mode", () => ({ useAccessMode: () => ({ known: true, restricted: context.restricted, purchasesBlocked: context.purchasesBlocked }) }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ i18n: { language: context.language } }) }));

const label = { ru: "Очки", en: "Score" };
const game: Game = {
  id: "39efe288-bf79-4a3c-b66c-48def01298af", revision: 3, sequence: 12, title: { ru: "Остров", en: "Island" },
  message: { ru: "<b>Сокровища</b>", en: "Treasure" },
  moves: [{ label: { ru: "В путь", en: "Go" }, cost: 0 }, { label: { ru: "Сундук", en: "Chest" }, cost: 5 }],
  joined: true, readUser: true, readSubscription: true, requiresSubscription: true,
  events: ["renewal", "refund", "chargeback", "login", "schedule"],
  subscriptions: [{ id: "A", name: "Alpha" }, { id: "B", name: "Beta" }], subscriptionId: "B",
  labels: [label, { ru: "Ключи", en: "Keys" }, { ru: "Шаги", en: "Steps" }], remaining: 2, points: 15,
  leaders: [{ rank: 1, score: 11, self: true }], state: [11, 0, 0], last: null,
};
const reply = (entry: Game, reason: string | null = null, confirmation?: string) =>
  ({ data: { games: [entry], reason, confirmation } });
const render = async () => {
  const post = vi.spyOn(apiClient, "post");
  const element = document.createElement("div");
  const root = createRoot(element);
  const client = new QueryClient();
  const tick = (ms = 10) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  async function show() {
    await act(async () => { root.render(<QueryClientProvider client={client}><BusinessGames /></QueryClientProvider>); });
    await tick();
  }
  async function close() {
    await act(async () => root.unmount());
    client.clear();
  }
  const button = (text: string) => {
    const node = [...element.querySelectorAll("button")].find(el => el.textContent?.includes(text));
    if (!node) throw Error("Missing button " + text);
    return node;
  };
  async function click(text: string) {
    await act(async () => button(text).click());
    await tick();
  }
  return { post, element, client, show, close, tick, click, button };
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  Object.assign(context, { account: "player", language: "ru", blocked: false, restricted: false, purchasesBlocked: false });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("suppresses games before sign-in, for restrictions, and with an old or invalid host", async () => {
  const h = await render();
  try {
    context.account = "";
    await h.show();
    context.account = "blocked";
    context.blocked = true;
    await h.show();
    context.blocked = false;
    context.restricted = true;
    await h.show();
    expect(h.post).not.toHaveBeenCalled();
    context.restricted = false;
    context.purchasesBlocked = true;
    await h.show();
    expect(h.post).not.toHaveBeenCalled();
    context.purchasesBlocked = false;
    h.post.mockResolvedValueOnce({ data: null });
    await h.show();
    expect(h.element.textContent).toBe("");
    context.account = "bad";
    h.post.mockResolvedValueOnce({ data: { games: [{ ...game, state: [1, 2] }], reason: null } });
    await h.show();
    expect(h.element.textContent).toBe("");
    context.account = "old";
    h.post.mockRejectedValueOnce({ response: { status: 404 } });
    await h.show();
    expect(h.element.textContent).toBe("");
    expect(h.post).toHaveBeenCalledTimes(3);
  } finally { await h.close(); }
});

it("shows the requested facts before joining, never chooses a subscription silently, and leaves explicitly", async () => {
  const h = await render();
  const idle = { ...game, joined: false, subscriptionId: null };
  h.post.mockResolvedValueOnce(reply(idle)).mockResolvedValueOnce(reply(game)).mockResolvedValueOnce(reply(idle));
  try {
    await h.show();
    expect(h.element.querySelector("b")).toBeNull();
    expect(h.element.textContent).toContain("возраст аккаунта");
    expect(h.element.textContent).toContain("по расписанию");
    expect(h.button("Присоединиться").disabled).toBe(true);
    const select = h.element.querySelector("select")!;
    expect(select.value).toBe("");
    await act(async () => {
      select.value = "B";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await h.click("Присоединиться");
    expect(h.post).toHaveBeenNthCalledWith(2, "/me/extension-game", {
      accountId: "player", action: "join", id: game.id, subscriptionId: "B", requestId: expect.any(String), revision: 3, sequence: 12,
    }, expect.objectContaining({ timeout: 12000 }));
    expect(h.element.textContent).toContain("Beta");
    expect(h.element.textContent).toContain("#1 · Вы");
    await h.click("Выйти из игры");
    expect(h.post.mock.calls[2][1]).toMatchObject({ action: "leave", id: game.id, subscriptionId: "B", sequence: 12 });
    expect(h.element.querySelector("select")).toBeTruthy();
  } finally { await h.close(); }
});

it("confirms a paid turn separately, preserves the request ID, prevents double taps and keeps the token out of caches", async () => {
  const h = await render();
  context.language = "en";
  h.post.mockResolvedValueOnce(reply(game)).mockResolvedValueOnce(reply(game, "confirm", "opaque-first"))
    .mockResolvedValueOnce(reply(game, "confirm", "opaque-second"))
    .mockResolvedValueOnce(reply({ ...game, sequence: 13, points: 10, remaining: 1,
      last: { kind: "promocode.issue", amount: 1, label, promoCode: "LOCAL_DEMO" } }));
  try {
    await h.show();
    await h.click("Chest");
    expect(h.element.textContent).toContain("Confirm charge");
    await h.click("Cancel");
    expect(h.post).toHaveBeenCalledTimes(2);
    await h.click("Chest");
    const fresh = h.post.mock.calls[2][1];
    expect(fresh).toEqual({ accountId: "player", action: "move", id: game.id, revision: 3, subscriptionId: "B", sequence: 12, requestId: expect.any(String), move: 2 });
    expect(fresh).not.toEqual(h.post.mock.calls[1][1]);
    expect(JSON.stringify(h.client.getQueriesData({ queryKey: ["extensions"] }))).not.toContain("opaque");
    expect(h.element.textContent).not.toContain("opaque");
    const charge = h.button("Confirm charge");
    await act(async () => { charge.click(); charge.click(); });
    await h.tick();
    expect(h.post).toHaveBeenCalledTimes(4);
    expect(h.post.mock.calls[3][1]).toEqual({ ...fresh as object, confirmation: "opaque-second" });
    expect(h.element.textContent).toContain("Last reward");
    expect(h.element.textContent).toContain("Promo code for extra days · 1");
    expect(h.element.textContent).toContain("Saved in your notifications");
    expect(h.element.textContent).toContain("LOCAL_DEMO");
    expect(h.element.textContent).not.toContain("Confirm charge");
  } finally { await h.close(); }
});

it("invalidates the confirmation on account change and refuses approval with a stale generation", async () => {
  const h = await render();
  h.post.mockResolvedValueOnce(reply(game)).mockResolvedValueOnce(reply(game, "confirm", "opaque"))
    .mockResolvedValueOnce(reply(game)).mockResolvedValueOnce(reply({ ...game, revision: 4 }, "confirm", "different"));
  try {
    await h.show();
    await h.click("Сундук");
    expect(h.element.textContent).toContain("Подтвердить списание");
    context.account = "another";
    await h.show();
    expect(h.post.mock.calls[2][1]).toEqual({ action: "list", accountId: "another" });
    expect(h.element.textContent).not.toContain("Подтвердить списание");
    await h.click("Сундук");
    expect(h.element.textContent).not.toContain("Подтвердить списание");
    expect(h.element.textContent).toContain("Состояние игры изменилось");
  } finally { await h.close(); }
});

it("clears the old player and rechecks the sign-in on an account mismatch", async () => {
  const h = await render();
  h.post.mockResolvedValueOnce(reply(game)).mockRejectedValueOnce({ response: { status: 409 } });
  h.client.setQueryData(["session"], { id: "player" });
  try {
    await h.show();
    await h.click("В путь");
    expect(h.element.textContent).toBe("");
    expect(h.client.getQueryState(["session"])?.isInvalidated).toBe(true);
    expect(h.post).toHaveBeenCalledTimes(2);
  } finally { await h.close(); }
});

it("recovers a lost charge response with read-only checks, without resending the turn", async () => {
  const h = await render();
  h.post.mockResolvedValueOnce(reply(game)).mockResolvedValueOnce(reply(game, "confirm", "opaque"))
    .mockResolvedValueOnce({ data: null }).mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(reply({ ...game, sequence: 13, points: 10 }));
  try {
    await h.show();
    await h.click("Сундук");
    await h.click("Подтвердить списание");
    expect(h.element.querySelector("[role=alert]")?.textContent).toContain("Ответ не получен");
    expect(h.element.textContent).not.toContain("Подтвердить списание");
    await h.click("Проверить состояние игры");
    expect(h.element.textContent).toContain("Баланс баллов · 10");
    expect(h.post.mock.calls.slice(3).map(call => call[1])).toEqual([
      { action: "list", accountId: "player" }, { action: "list", accountId: "player" },
    ]);
  } finally { await h.close(); }
});

it("does not restore a pending charge after the game disappears and returns", async () => {
  const h = await render();
  h.post.mockResolvedValueOnce(reply(game)).mockResolvedValueOnce(reply(game, "confirm", "opaque"))
    .mockResolvedValueOnce({ data: { games: [], reason: null } }).mockResolvedValueOnce(reply(game));
  try {
    await h.show();
    await h.click("Сундук");
    expect(h.element.textContent).toContain("Подтвердить списание");
    await h.tick(30_010);
    expect(h.element.textContent).toBe("");
    await h.tick(30_010);
    expect(h.element.textContent).toContain("Сундук");
    expect(h.element.textContent).not.toContain("Подтвердить списание");
  } finally { await h.close(); }
});

it("allows only one free move in flight, displays a budget refusal and removes a revoked game", async () => {
  const h = await render();
  h.post.mockResolvedValueOnce(reply(game)).mockResolvedValueOnce(reply(game, "budget")).mockResolvedValueOnce({ data: null });
  try {
    await h.show();
    const move = h.button("В путь");
    await act(async () => { move.click(); move.click(); });
    await h.tick();
    expect(h.post).toHaveBeenCalledTimes(2);
    expect(h.post.mock.calls[1][1]).toMatchObject({ action: "move", move: 1, sequence: 12 });
    expect(h.element.textContent).toContain("Лимит наград");
    await h.tick(30_000);
    expect(h.element.textContent).toBe("");
  } finally { await h.close(); }
});

it("keeps a canvas game out of the legacy move flow and starts only on a deliberate click", async () => {
  const h = await render();
  const arena = { scene: "rooftops" as const, targets: [{ x: 100, y: 200, radius: 80 }],
    shots: 20, seconds: 30, intervalMs: 120, threshold: 15, round: null, lastHits: null, rank: null, dailyCodes: [] };
  try {
    h.post.mockResolvedValue(reply({ ...game, arena }));
    await h.show();
    expect(h.element.textContent).not.toContain("В путь");
    expect(h.post).toHaveBeenCalledTimes(1);
    await act(async () => h.button("Начать серию").click());
    expect(h.post.mock.calls.at(-1)?.[1]).toMatchObject({
      action: "start", accountId: context.account, sequence: game.sequence, subscriptionId: "B",
    });
  } finally { await h.close(); }
});

it("locks smoky zones, shows progress and still confirms a paid board move", async () => {
  const h = await render();
  const board: NonNullable<Game["board"]> = { columns: 1, actions: [
    { glyph: "orb", meter: { counter: 1, goal: 1000 }, blocked: [] },
    { glyph: "roofs", blocked: [{ counter: 2, value: 2 }] },
  ] };
  try {
    h.post.mockResolvedValueOnce(reply({ ...game, board, state: [0,999,2] }))
      .mockResolvedValueOnce(reply({ ...game, board, state: [0,1000,0], sequence: 13 }))
      .mockResolvedValueOnce(reply({ ...game, board, state: [0,1000,0], sequence: 13 }, "confirm", "pending"));
    await h.show();
    expect(h.element.textContent).toContain("999 / 1000");
    expect(h.button("Сундук").disabled).toBe(true);
    await h.click("В путь");
    expect(h.button("В путь").disabled).toBe(true);
    expect(h.button("Сундук").disabled).toBe(false);
    await h.click("Сундук");
    expect(h.element.textContent).toContain("Подтвердить списание");
  } finally { await h.close(); }
});
