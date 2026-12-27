// @vitest-environment jsdom
/**
 * «События» — the contest cards (29.10.2026).
 *
 * Rendered through the real page with the real dictionaries: the conditions
 * a contest asks for (a channel, tickets), a contest that has not started
 * yet, the winners of a finished one with their names masked, a cancelled one
 * the person had entered, the draw key folded away — and an entry Telegram
 * refused, which leaves the link to the channel on the card.
 */
import { notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import i18next, { type TFunction } from "i18next";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  getContests: vi.fn(),
  getWheel: vi.fn(),
  enterContest: vi.fn(),
  watchContest: vi.fn(),
}));
const translate = vi.hoisted(() => ({
  t: ((key: string) => key) as (key: string, options?: Record<string, unknown>) => string,
}));
const opened = vi.hoisted(() => ({ urls: [] as string[] }));

vi.mock("@/lib/api-client", () => api);
vi.mock("react-router", () => ({
  Link: ({ children, to }: { readonly children?: ReactNode; readonly to: string }) => <a href={to}>{children}</a>,
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: unknown) =>
      translate.t(key, typeof options === "string" ? { defaultValue: options } : (options as Record<string, unknown>)),
    i18n: { language: "ru" },
  }),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/components/ui/back-button", () => ({ BackButton: () => null }));
vi.mock("@/lib/utils", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/lib/utils")>();
  return { ...actual, openExternalUrl: (url: string) => opened.urls.push(url) };
});

import EventsPage from "../src/features/events/events-page";
import { ru } from "../src/i18n/ru";
import type { ContestView } from "../src/lib/api-client/contests";

const HOUR = 60 * 60 * 1000;
const HASH = "a".repeat(64);
const SEED = "b".repeat(64);

function contest(overrides: Partial<ContestView>): ContestView {
  return {
    id: "c-running",
    title: { ru: "Осенний розыгрыш" },
    description: { ru: "Правила:\nподпишитесь и ждите" },
    status: "ACTIVE",
    startAt: new Date(Date.now() - HOUR).toISOString(),
    endAt: new Date(Date.now() + 50 * HOUR).toISOString(),
    entries: 12,
    prizes: [{ place: 1, kind: "DAYS", title: { ru: "30 дней" }, amount: 30 }],
    entered: false,
    closed: null,
    myResult: null,
    channel: null,
    tickets: null,
    seedHash: HASH,
    seed: null,
    winners: null,
    drawnEntries: null,
    drawnTickets: null,
    ...overrides,
  };
}

let ruT: TFunction;
let root: Root | null = null;
let container: HTMLDivElement | null = null;
let queryClient: QueryClient;

beforeAll(async () => {
  const instance = i18next.createInstance();
  await instance.init({ lng: "ru", resources: { ru: { translation: ru } }, interpolation: { escapeValue: false } });
  ruT = instance.t.bind(instance);
});

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  notifyManager.setScheduler(queueMicrotask);
  translate.t = (key, options) => ruT(key, options);
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  api.getWheel.mockResolvedValue({ enabled: false, canSpin: false });
  opened.urls = [];
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  vi.clearAllMocks();
});

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  });
}

async function show(contests: ContestView[]): Promise<void> {
  api.getContests.mockResolvedValue(contests);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <QueryClientProvider client={queryClient}>
        <EventsPage />
      </QueryClientProvider>,
    );
  });
  await settle();
  await settle();
}

function text(): string {
  return container?.textContent ?? "";
}

function button(label: string): HTMLButtonElement {
  const found = [...(container?.querySelectorAll("button") ?? [])].find((el) => el.textContent?.includes(label));
  expect(found, `a button «${label}»`).toBeDefined();
  return found as HTMLButtonElement;
}

it("shows a retry instead of an empty contests list when offline", async () => {
  api.getContests.mockRejectedValueOnce(new Error("offline"));
  await show([]);
  expect(text()).toContain(ru.readFailure.load);
  expect(text()).not.toContain(ru.events.empty);
});

describe("a running contest", () => {
  it("keeps the rules' line breaks and says when the draw is", async () => {
    await show([contest({ endAt: new Date(Date.now() + 100 * HOUR).toISOString() })]);

    const description = container?.querySelector("p.whitespace-pre-line");
    expect(description?.textContent).toBe("Правила:\nподпишитесь и ждите");
    expect(text()).toMatch(/Розыгрыш через 4 дня/);
  });

  it("says when a contest that has not started yet will start", async () => {
    await show([contest({ startAt: new Date(Date.now() + 3 * HOUR).toISOString(), closed: "NOT_STARTED" })]);

    expect(text()).toMatch(/Начнётся /);
    expect(text()).toContain(ru.events.refusal.NOT_STARTED);
  });

  it("lists what earns tickets and how many the person holds", async () => {
    await show([contest({ tickets: { perPurchase: 2, perReferral: 5, max: 10, mine: 3 } })]);

    expect(text()).toContain("У вас 3 билета");
    expect(text()).toContain("+2 за каждую оплату");
    expect(text()).toContain("+5 за каждого друга, который оплатит подписку");
    expect(text()).toContain("не больше 10");
  });

  it("shows a spend ticket, threshold progress and net amounts without losing the entry button", async () => {
    await show([contest({ tickets: { perPurchase: 0, perReferral: 0, max: 20, mine: 10,
      spend: { mode: "TOTAL", entry: 0, purchases: ["RENEW"], tiers: [{ from: 1, priceMinor: 10000 }, { from: 11, priceMinor: 20000 }],
        currency: "RUB", total: "105000", count: 10, spend: 10, referrals: 0, next: 15000, progress: 25, unpriced: false,
        history: [{ at: new Date().toISOString(), amount: "10000", returned: "20000", tickets: 1, unpriced: false }],
      },
    } })]);
    expect(text()).toContain("из 20");
    expect(container?.querySelector('[aria-live]')?.textContent).toBe("10");
    expect(text()).toContain(ru.events.spend.needed);
    expect(text()).toContain("150\u00a0₽");
    expect(text()).toContain("Не зачтено 200\u00a0₽");
    expect(text()).toContain("С 11-го билета");
    expect(text()).toContain("#10");
    expect(text()).toContain(ru.events.spend.preview);
    expect(button(ru.events.enter).disabled).toBe(false);
    expect(text()).toContain(ru.events.spend.RENEW);
    expect(text()).not.toContain(ru.events.spend.ADDITIONAL);
  });

  it("updates the existing ticket after a payment and then a refund", async () => {
    const view = (count: number, total: string, next: number) => [contest({
      entered: true,
      tickets: {
        perPurchase: 0, perReferral: 0, max: 50, mine: count,
        spend: {
          mode: "TOTAL", entry: 0, purchases: ["RENEW"],
          tiers: [{ from: 1, priceMinor: 10000 }, { from: 11, priceMinor: 20000 }],
          currency: "RUB", total, count, spend: count, referrals: 0,
          next, progress: count === 9 ? 50 : 25, unpriced: false, history: [],
        },
      },
    })];
    await show(view(9, "95000", 5000));
    const ticket = container?.querySelector('[data-testid="contest-tickets"]');
    expect(ticket?.querySelector('[aria-live]')?.textContent).toBe("9");
    for (const [count, sum, delta] of [[11, "125000", "+2"], [10, "105000", "−1"]] as const) {
      act(() => { queryClient.setQueryData(["contests"], view(count, sum, 15000)); });
      await settle();
      expect(container?.querySelector('[data-testid="contest-tickets"]')).toBe(ticket);
      expect(ticket?.querySelector('[aria-live]')?.textContent).toBe(String(count));
      expect(ticket?.textContent).toContain(delta);
      expect(text()).toContain(ru.events.spend.needed);
      expect(text()).toContain("150\u00a0₽");
    }
  });

  it("shows a zero-ticket entry with per-payment terms and no invented progress", async () => {
    await show([contest({ entered: true, tickets: { perPurchase: 0, perReferral: 0, max: 20, mine: 0,
      spend: { mode: "PAYMENT", entry: 0, purchases: ["RENEW"], tiers: [{ from: 1, priceMinor: 10000 }], currency: "RUB", total: "5000",
        count: 0, spend: 0, referrals: 0, next: 10000, progress: 0, unpriced: false, history: [] },
    } })]);
    expect(text()).toContain(ru.events.spend.action.RENEW);
    expect(text()).toContain(ru.events.spend.each);
    expect(text()).toContain("100\u00a0₽");
    expect(text()).toContain(ru.events.spend.registered);
    expect(text()).not.toContain(ru.events.youAreIn);
    expect(text()).not.toContain(ru.events.spend.needed);
    expect(text()).not.toContain(ru.events.spend.first);
    expect(text()).not.toContain(ru.events.spend.NEW);
  });

  it("keeps details folded and stops prompting for payments at the cap or after closing", async () => {
    const tickets = {
      perPurchase: 0, perReferral: 0, max: 10, mine: 10,
      spend: { mode: "TOTAL", entry: 0, purchases: ["NEW"], tiers: [{ from: 1, priceMinor: 10000 }],
        currency: "RUB", total: "100000", count: 10, spend: 10, referrals: 0, next: null, progress: 100,
        unpriced: false, history: [{ at: new Date().toISOString(), amount: "100000", returned: "5000", tickets: 10, unpriced: false }] },
    } satisfies NonNullable<ContestView["tickets"]>;
    await show([contest({ entered: true, tickets }), contest({
      id: "ended", entered: true, endAt: new Date(Date.now() - HOUR).toISOString(),
      tickets: { ...tickets, max: 20, spend: { ...tickets.spend, next: 10000 } },
    })]);
    expect(text()).toContain(ru.events.spend.max);
    expect(text()).toContain(ru.events.spend.ended);
    expect(text()).not.toContain(ru.events.spend.needed);
    const sections = [...container!.querySelectorAll('[data-testid="contest-tickets"] details')];
    expect(sections).toHaveLength(4);
    expect(sections.every(section => !section.hasAttribute("open"))).toBe(true);
    expect(sections[0]?.getAttribute("name")).not.toBe(sections[2]?.getAttribute("name"));
    expect(sections[1]?.textContent).toContain("Не зачтено 50\u00a0₽");
    expect(sections[1]?.textContent).not.toContain(ru.events.spend.recent);
  });

  it("does not ask people to pay if they cannot enter", async () => {
    const tickets = {
      perPurchase: 0, perReferral: 0, max: 10, mine: 0,
      spend: { mode: "TOTAL", entry: 0, purchases: ["RENEW"], tiers: [{ from: 1, priceMinor: 10000 }],
        currency: "RUB", total: "0", count: 0, spend: 0, referrals: 0, next: 10000, progress: 0,
        unpriced: false, history: [] },
    } satisfies NonNullable<ContestView["tickets"]>;
    await show([
      contest({ closed: "NOT_ELIGIBLE", tickets }),
      contest({ id: "later", closed: "NOT_STARTED", tickets }),
      contest({ id: "ended", entered: true, closed: "ENDED", tickets }),
    ]);
    expect(text()).not.toContain(ru.events.spend.action.RENEW);
    expect(text()).not.toContain(ru.events.spend.first);
    expect(text()).toContain(ru.events.refusal.NOT_ELIGIBLE);
    expect(text()).toContain(ru.events.refusal.NOT_STARTED);
    expect(text()).toContain(ru.events.spend.noTickets);
    expect(text()).not.toContain(ru.events.spend.registered);
  });

  it("shows each weighted payment threshold and closes the card on the server clock", async () => {
    const item = contest({
      entered: true, manualDraw: true, poolTickets: 100,
      tickets: { perPurchase: 0, perReferral: 0, max: null, mine: 1,
        spend: { mode: "TOTAL", entry: 0, purchases: ["RENEW","ADDITIONAL"], weights: { RENEW: 200, ADDITIONAL: 50 },
          tiers: [{ from: 1, priceMinor: 10000 }], currency: "RUB", total: "10000", count: 1,
          spend: 1, referrals: 0, next: 10000, progress: 0, unpriced: false,
          history: [{at: new Date().toISOString(),kind:"RENEW",base:"5000",amount:"10000",returned:"0",tickets:1,unpriced:false}] },
      },
    });
    await show([item]);
    expect(text()).toContain("50\u00a0₽");
    expect(text()).toContain("200\u00a0₽");
    expect(text()).toContain("≈ 1%");
    expect(text()).not.toContain("Розыгрыш через");
    act(() => { queryClient.setQueryData(["contests"], [{...item,serverTime:item.endAt,closed:"ENDED"}]); });
    await settle();
    expect(text()).toContain(ru.events.spend.waiting);
    expect(text()).not.toContain(ru.events.spend.ways);
    expect(text()).not.toContain(ru.events.spend.weighted);
    expect(container?.querySelector('[data-testid="contest-live-dot"]')).toBeNull();
    act(() => { queryClient.setQueryData(["contests"], [{...item, status:"DRAWN", winningTicket:42,
      myResult:{place:1,prizeTitle:{ru:"Год"},status:"PENDING",held:true,prize:null,ticketId:null}}]); });
    await settle();
    expect(text()).toContain("№ 0042");
    expect(text()).toContain(ru.events.spend.finalTickets);
    expect(text()).not.toContain(ru.events.spend.waiting);
  });

  it("closes on deadline without waiting for another response", async () => {
    const item = contest({ manualDraw:true,endAt:new Date(Date.now()+250).toISOString() });
    await show([item]);
    expect(button(ru.events.enter)).toBeDefined();
    await act(async () => { await new Promise(resolve=>setTimeout(resolve,300)) });
    await settle();
    expect(text()).toContain(ru.events.spend.waiting);
    expect(text()).not.toContain(ru.events.enter);
  });

  it("links to the channel a contest asks for", async () => {
    await show([contest({ channel: { joinUrl: "https://t.me/contest_news" } })]);

    expect(text()).toContain(ru.events.channel.needed);
    act(() => button(ru.events.channel.open).click());
    expect(opened.urls).toEqual(["https://t.me/contest_news"]);
  });

  it("leaves the link on the card when Telegram refuses the entry", async () => {
    api.enterContest.mockResolvedValue({ entered: false, reason: "CHANNEL_REQUIRED", joinUrl: "https://t.me/+invite" });
    await show([contest({})]);

    act(() => button(ru.events.enter).click());
    await settle();

    expect(api.enterContest).toHaveBeenCalledWith("c-running");
    act(() => button(ru.events.channel.open).click());
    expect(opened.urls).toEqual(["https://t.me/+invite"]);
  });

  it("shows the draw key's fingerprint, not the key", async () => {
    await show([contest({})]);

    expect(text()).toContain(`SHA-256: ${HASH}`);
    expect(text()).not.toContain(SEED);
  });

  it("stops pulsing «live» once the end has passed, while the draw is still to come", async () => {
    await show([
      contest({}),
      contest({
        id: "c-ended",
        startAt: new Date(Date.now() - 50 * HOUR).toISOString(),
        endAt: new Date(Date.now() - 60_000).toISOString(),
        closed: "ENDED",
      }),
    ]);

    expect(container?.querySelectorAll('[data-testid="contest-live-dot"]').length, "only the running one").toBe(1);
  });
});

describe("a finished contest", () => {
  const drawn = contest({
    id: "c-drawn",
    status: "DRAWN",
    entered: false,
    seed: SEED,
    drawnEntries: 40,
    winners: [
      { place: 1, name: "Ив***в", prizeTitle: { ru: "30 дней" } },
      { place: 2, name: null, prizeTitle: { ru: "100 баллов" } },
    ],
  });

  it("plays the saved drum automatically once, lets the viewer reveal a place, and honors single view", async () => {
    api.watchContest.mockResolvedValue({style:"DRUM",rounds:[
      {place:1,name:"А***",mine:true,prizeTitle:{ru:"Год"},serial:73,chance:0.01,color:7,reel:Array(30).fill(73)},
      {place:2,name:"Б***",mine:false,prizeTitle:{ru:"Месяц"},color:2},
    ]});
    await show([{...drawn,entered:true,replay:{style:"DRUM",autoplay:true,repeat:false,viewed:false,drawnAt:new Date().toISOString()}}]);
    await settle();
    expect(api.watchContest).toHaveBeenCalledWith(drawn.id,true);
    const dialog=document.querySelector('[role="dialog"]')!;
    expect(dialog?.querySelector(".cr-reel")).toBeTruthy();
    const click=async(label:string)=>{
      const btn=Array.from(dialog.querySelectorAll("button")).find(el=>el.textContent?.includes(label));
      expect(btn).toBeTruthy();
      act(()=>btn!.click());
      await settle();
    };
    await click(ru.events.replay.skip);
    expect(dialog.textContent).toContain(ru.events.replay.mine);
    expect(dialog.textContent).toContain("0073");
    await click(ru.events.replay.all);
    expect(dialog.querySelectorAll("li")).toHaveLength(2);
    expect(dialog.textContent).not.toContain(ru.events.replay.startOther);
    await click(ru.events.replay.done);
    expect(text()).not.toContain(ru.events.replay.again);
    expect(api.watchContest).toHaveBeenCalledTimes(1);
  });

  it("only requests replay on tap when autoplay is disabled and can replay both styles locally", async () => {
    api.watchContest.mockResolvedValue({style:"WHEEL",rounds:[{place:1,name:"A***",mine:false,prizeTitle:{ru:"Год"},color:3}]});
    await show([{...drawn,replay:{style:"WHEEL",autoplay:false,repeat:true,viewed:false,drawnAt:new Date().toISOString()}}]);
    expect(api.watchContest).not.toHaveBeenCalled();
    act(()=>button(ru.events.replay.watch).click());
    await settle();
    const dialog=document.querySelector('[role="dialog"]')!;
    expect(dialog.querySelector(".cr-wheel")).toBeTruthy();
    const click=(label:string)=>act(()=>Array.from(dialog.querySelectorAll("button")).find(el=>el.textContent?.includes(label))!.click());
    click(ru.events.replay.all);
    expect(dialog.textContent).not.toContain("№");
    expect(dialog.textContent).not.toContain("%");
    click(ru.events.replay.drum);
    expect(dialog.querySelector(".cr-reel")).toBeTruthy();
    expect(dialog.textContent).not.toContain("№");
    expect(api.watchContest).toHaveBeenCalledTimes(1);
  });

  it("shows everybody who won, with masked names", async () => {
    await show([drawn]);

    const winners = container?.querySelector('[data-testid="contest-winners"]')?.textContent ?? "";
    expect(winners).toContain("Ив***в");
    expect(winners).toContain(ru.events.winnerAnon);
    expect(winners).toContain("100 баллов");
  });

  it("does not tell somebody who never entered that they were unlucky", async () => {
    await show([drawn]);

    expect(text()).not.toContain(ru.events.result.notThisTime);
    expect(text()).toContain("40 участников");
  });

  it("tells an entrant how they did", async () => {
    await show([{ ...drawn, entered: true }]);

    expect(text()).toContain(ru.events.result.notThisTime);
  });

  it("reveals the draw key after the draw", async () => {
    await show([drawn]);

    expect(text()).toContain(SEED);
    expect(text()).toContain(`SHA-256: ${HASH}`);
  });

  it("marks a cancelled contest the person had entered, rather than dropping it", async () => {
    await show([contest({ id: "c-cancelled", status: "CANCELLED", entered: true })]);

    expect(text()).toContain(ru.events.cancelled);
    expect(text()).not.toContain(ru.events.fairness.title);
  });
});

/**
 * The wheel's burst over a won contest (30.10.2026). Once per device: a
 * party on every visit to the page would stop meaning anything. jsdom has no
 * IntersectionObserver, so here the card counts as seen the moment it shows.
 */
describe("a win", () => {
  const won = (status: "SETTLED" | "PENDING" | "REFUSED"): ContestView =>
    contest({
      id: `c-won-${status}`,
      status: "DRAWN",
      entered: true,
      seed: SEED,
      myResult: { place: 1, prizeTitle: { ru: "30 дней" }, status, prize: null, ticketId: null },
    });
  const burstIn = (card: Element | null | undefined): Element | null => card?.querySelector(":scope > div[aria-hidden]") ?? null;
  const cards = (): Element[] => [...(container?.querySelectorAll('[data-testid="contest-card"]') ?? [])];

  beforeEach(() => window.localStorage.removeItem("reiwa:contests-celebrated:v1"));

  it("is celebrated the first time this device shows it, and only then", async () => {
    await show([won("SETTLED")]);
    expect(burstIn(cards()[0]), "the first look").not.toBeNull();
    expect(burstIn(cards()[0])?.querySelectorAll("span").length, "with confetti").toBeGreaterThan(0);

    act(() => root?.unmount());
    container?.remove();
    await show([won("SETTLED")]);

    expect(burstIn(cards()[0]), "the second look just says it").toBeNull();
    expect(text()).toContain("30 дней");
  });

  it("lights a prize still owed without the confetti, and leaves a refused one alone", async () => {
    await show([won("PENDING"), won("REFUSED")]);
    const [owed, refused] = cards();

    expect(burstIn(owed)).not.toBeNull();
    expect(burstIn(owed)?.querySelectorAll("span").length, "no confetti for a prize still owed").toBe(0);
    expect(burstIn(refused)).toBeNull();
  });
});

describe("a leaderboard", () => {
  const board = (overrides: Partial<NonNullable<ContestView["leaderboard"]>> = {}): ContestView["leaderboard"] => ({
    metric: "TRAFFIC",
    currency: "RUB",
    minScore: null,
    top: [
      { rank: 1, name: "Ан***а", score: 12.4 * 1024 ** 3, me: false },
      { rank: 2, name: "Бо***с", score: 5 * 1024 ** 3, me: false },
    ],
    total: 57,
    mine: { rank: 14, score: 1024 ** 3 },
    toPrize: 4 * 1024 ** 3 + 1,
    ...overrides,
  });
  const ranked = (overrides: Partial<ContestView> = {}): ContestView =>
    contest({
      id: "c-board",
      kind: "LEADERBOARD",
      closed: "AUTOMATIC",
      seedHash: null,
      prizes: [
        { place: 1, kind: "POINTS", title: { ru: "1000 баллов" }, amount: 1000 },
        { place: 2, placeTo: 10, kind: "POINTS", title: { ru: "100 баллов" }, amount: 100 },
      ],
      leaderboard: board(),
      ...overrides,
    });

  it("shows the top with masked names, my place, and how far a prize is — with no button", async () => {
    await show([ranked()]);

    const shown = container?.querySelector('[data-testid="contest-leaderboard"]')?.textContent ?? "";
    expect(shown).toContain(ru.events.board.metric.TRAFFIC);
    expect(shown).toContain("Ан***а");
    expect(shown).toContain("12,4 ГБ");
    expect(container?.querySelector('[data-testid="contest-my-place"]')?.textContent).toBe("Ваше место — 14, результат — 1 ГБ");
    expect(container?.querySelector('[data-testid="contest-to-prize"]')?.textContent).toContain("До призового места не хватает: 4 ГБ");
    expect(text()).toContain("57 в рейтинге");
    expect(text()).toContain("2–10 место:");
    expect(container?.querySelectorAll("button").length, "nothing to enter").toBe(0);
    expect(text()).not.toContain(ru.events.fairness.title);
  });

  it("stops inviting users to increase a score after the deadline, even when the draw is pending", async () => {
    await show([ranked({ closed: "ENDED", endAt: new Date(Date.now() - 1500).toISOString() })]);
    expect(text()).toContain(ru.events.board.pending);
    expect(container?.querySelector('[data-testid="contest-to-prize"]')).toBeNull();
    expect(text()).not.toContain(ru.events.board.everyone);
  });

  it("does not tell somebody outside the audience that everybody is on the board", async () => {
    await show([ranked({ closed: "NOT_ELIGIBLE", leaderboard: board({ mine: null, toPrize: null }) })]);

    expect(text()).toContain(ru.events.refusal.NOT_ELIGIBLE);
    expect(text()).not.toContain(ru.events.board.everyone);
  });

  it("marks my own row in the top instead of repeating my place", async () => {
    await show([
      ranked({
        leaderboard: board({
          metric: "REFERRALS_PAID",
          top: [{ rank: 1, name: "Ми***й", score: 3, me: true }],
          mine: { rank: 1, score: 3 },
          toPrize: 0,
        }),
      }),
    ]);

    expect(text()).toContain(ru.events.board.you);
    expect(text()).toContain("3 друга");
    expect(text()).not.toContain("Ми***й");
    expect(container?.querySelector('[data-testid="contest-my-place"]')).toBeNull();
    expect(text()).toContain(ru.events.board.holding);
  });

  it("says roubles for payments", async () => {
    await show([ranked({ leaderboard: board({ metric: "PAYMENTS_SUM", top: [{ rank: 1, name: "Ан***а", score: 125_000, me: false }] }) })]);

    expect(text().replace(/\s/g, " ")).toContain("1 250 ₽");
  });

  it("tells a winner whose prize waits for the operator's check", async () => {
    await show([
      ranked({
        status: "DRAWN",
        leaderboard: board({ toPrize: null, mine: { rank: 1, score: 3 } }),
        myResult: {
          place: 1,
          prizeTitle: { ru: "1000 баллов" },
          status: "PENDING",
          prize: null,
          ticketId: null,
          held: true,
          score: 3,
        },
      }),
    ]);

    expect(text()).toContain(ru.events.result.held);
    expect(text()).not.toContain(ru.events.result.pending);
  });

  it("gives somebody without a prize their place, not a draw's «не повезло»", async () => {
    await show([ranked({ status: "DRAWN", entered: true, leaderboard: board({ toPrize: null }) })]);

    expect(container?.querySelector('[data-testid="contest-my-place"]')?.textContent).toBe("Ваше место — 14, результат — 1 ГБ");
    expect(text()).not.toContain(ru.events.result.notThisTime);
    expect(container?.querySelector('[data-testid="contest-to-prize"]')).toBeNull();
  });
});
