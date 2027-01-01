import { ProfileCatalog } from "./catalog70";
import { reconcileDrafts } from "./round37";
import { loadGameList } from "./game-list";
import { platformProvider } from "@/lib/api-client/platform50";
import type { PlatformProvider, RequestResult90 } from "./runtime40/bridge";
import { MoveBoard } from "./move-board";
import { Arcade } from "./arena";
import { Component, type ReactNode, lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { AppWindow, ChevronDown, Gamepad2, Gift, Trophy } from "lucide-react";
import { SESSION_QUERY_KEY, useSession } from "@/hooks/use-session";
import { readFailureStatus } from "@/lib/read-failure";
import { useAccessMode } from "@/lib/use-access-mode";
import { subscriptionQueryKeys } from "@/lib/subscription-query-keys";
import { gameRequest, gameRequestId, type Game, type GameCommand, type GameEvent, type GameReason } from "@/lib/api-client/extension-game";

const GameStudio = lazy(() => import("./game-studio"));
const GameSeason = lazy(() => import("./game-season"));
const Forms80 = lazy(() => import("./forms80"));
const Runtime40 = lazy(() => import("./runtime40"));

type Locale = "ru" | "en";

// Loading a plugin chunk must not strand the cabinet, its native actions or
// a user's existing form. Unmounting the guest also clears replacement mode.
class RuntimeBoundary extends Component<{ locale: Locale; children: ReactNode }, {failed:boolean}> {
  state = {failed:false};
  static getDerivedStateFromError() { return {failed:true}; }
  render() {
    return this.state.failed ? <p role="status" className={muted}>{this.props.locale === "ru" ?
      "Не удалось открыть плагин. Обновите страницу и попробуйте ещё раз." :
      "Could not open the plugin. Refresh the page and try again."}</p> : this.props.children;
  }
}
type Placement = Exclude<NonNullable<Game["runtime"]>["placements"][number], "admin">;
type GameSelection = {
  selectedId?: string; selectedRevision?: number; catalog?: boolean; route?: string; placement?: Placement; preferred?: string;
  replacement?: {revision:number; onReadyChange:(ready:boolean) => void};
};
const events: Record<GameEvent, Record<Locale, string>> = {
  registration: { ru: "регистрация в сервисе", en: "service registration" },
  firstPurchase: { ru: "первая покупка", en: "first purchase" },
  renewal: { ru: "продление", en: "renewal" },
  addon: { ru: "покупка допуслуги", en: "add-on purchase" },
  referral: { ru: "приглашение друга", en: "referral" },
  login: { ru: "вход раз в день", en: "daily visit" },
  birthday: { ru: "день рождения", en: "birthday" },
  refund: { ru: "возврат", en: "refund" },
  chargeback: { ru: "оспаривание платежа", en: "chargeback" },
  expiry: { ru: "окончание подписки", en: "subscription expiry" },
  schedule: { ru: "запуск по расписанию", en: "scheduled run" },
};

const sharedEvents = {
  purchaseConfirmed:{ru:"подтверждение покупки",en:"purchase confirmation"},
  paymentReversed:{ru:"отмена платежа",en:"payment reversal"},
  planChanged:{ru:"смена тарифа",en:"plan change"},
  supportReply:{ru:"ответ поддержки",en:"support reply"},
};
const errors: Record<Exclude<GameReason, "confirm"> | "network", Record<Locale, string>> = {
  age: { ru: "Пока не хватает стажа в сервисе.", en: "Your account is too new to play." },
  paid: { ru: "Нужна оплаченная подписка.", en: "A paid subscription is required." },
  plan: { ru: "Тариф не подходит для игры.", en: "This plan is not eligible." },
  attempts: { ru: "На сегодня попытки закончились.", en: "No turns left today." },
  points: { ru: "Недостаточно баллов.", en: "Not enough points." },
  subscription: { ru: "Проверьте выбранную подписку.", en: "Check the selected subscription." },
  budget: { ru: "Лимит наград исчерпан.", en: "The reward limit has been reached." },
  invalid: { ru: "Этот ход недоступен.", en: "This move is unavailable." },
  stale: { ru: "Состояние игры изменилось. Проверьте данные.", en: "The game changed. Review the current state." },
  paused: { ru: "Игра приостановлена.", en: "This game is paused." },
  busy: { ru: "Игра занята. Попробуйте позже.", en: "The game is busy. Try again later." },
  network: { ru: "Ответ не получен. Проверьте состояние игры перед новым ходом.", en: "No reply. Check your game before taking another turn." },
};

// Never rely on a package-authored caption alone to describe a real award.
function awardDetail(award: NonNullable<Game["last"]>, locale: Locale) {
  const ru = locale === "ru";
  const n = award.amount.toLocaleString(locale);
  switch (award.kind) {
    case "points.credit": return ru ? "Начислено баллов · " + n : "Points credited · " + n;
    case "subscription.extend": return ru ? "Дней продления · " + n : "Days added · " + n;
    case "subscription.traffic.add": return ru ? "Добавлено ГБ · " + n : "GB added · " + n;
    case "subscription.devices.add": return ru ? "Новых слотов устройств · " + n : "Device slots added · " + n;
    case "discount.grant": return (ru ? "Скидка · " : "Discount · ") + n + "%";
    case "promocode.issue": return ru ? "Промокод на продление, дней · " + n : "Promo code for extra days · " + n;
    case "notification.send.self": return ru ? "Сообщение в кабинете" : "Inbox message";
    default: return null;
  }
}

function pointCost(value: number, locale: Locale) {
  const count = value.toLocaleString(locale);
  if (locale === "en") return count + (value === 1 ? " point" : " points");
  const category = new Intl.PluralRules("ru").select(value);
  return count + (category === "one" ? " балл" : category === "few" ? " балла" : " баллов");
}

const actionStyle = "min-h-11 rounded-[var(--radius-pill)] px-4 py-2 text-sm font-medium disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-(--brand-primary) motion-safe:transition-colors";
const primary = actionStyle + " bg-(--brand-primary) text-(--brand-primary-fg)";
const secondary = actionStyle + " border border-(--color-border-soft) bg-(--color-surface-high) hover:border-(--brand-primary)";
const muted = "text-sm text-(--brand-muted-foreground)";

function subscribe(refresh: () => void) {
  document.addEventListener("visibilitychange", refresh);
  window.addEventListener("offline", refresh);
  window.addEventListener("online", refresh);
  return () => {
    document.removeEventListener("visibilitychange", refresh);
    window.removeEventListener("offline", refresh);
    window.removeEventListener("online", refresh);
  };
}

function visible() {
  return navigator.onLine && !document.hidden;
}

export default function BusinessGames({ selectedId, selectedRevision, preferred, replacement, catalog, route, placement = "profile" }: GameSelection = {}) {
  const { session } = useSession();
  const { known, restricted, purchasesBlocked } = useAccessMode();
  const show = useSyncExternalStore(subscribe, visible, () => false);
  if (!show || !known || restricted || purchasesBlocked || session?.isBlocked || !session?.id) return null;
  const account = session.id;
  return <>
    {!selectedId && placement === "profile" && <ProfileCatalog accountId={account} key={JSON.stringify([account,preferred,route])} preferred={preferred}
      render={(item,linked) => <LiveGames key={item.id + ":" + item.revision} account={account}
        selectedId={item.id} selectedRevision={item.revision} catalog route={linked ? route : undefined} />} />}
    <LiveGames key={session.id} account={session.id} preferred={preferred} selectedId={selectedId}
      selectedRevision={selectedRevision} catalog={catalog} replacement={replacement} placement={placement} />
  </>;
}

type Confirmation = { command: GameCommand; cost: number; label: Game["title"] };
type Failure = { id: string; reason: keyof typeof errors };

function matchesCharge({ command, cost, label }: Confirmation, game: Game) {
  const move = command.move ? game.moves[command.move - 1] : undefined;
  return game.joined && command.id === game.id && command.revision === game.revision &&
    command.sequence === game.sequence && command.subscriptionId === game.subscriptionId &&
    (!game.runtime || (!!game.runtime.js && command.roomVersion === game.runtime.room?.version)) &&
    move?.cost === cost && move.label.ru === label.ru && move.label.en === label.en;
}

function LiveGames({ account, selectedId, selectedRevision, preferred, replacement, catalog, route, placement = "profile" }: GameSelection & { account: string }) {
  const { i18n } = useTranslation();
  const locale = i18n.language.startsWith("ru") ? "ru" : "en";
  const client = useQueryClient();
  const app = catalog && selectedId && selectedRevision ? {id:selectedId, revision:selectedRevision} : undefined;
  const key = app ? ["extensions", "catalog-app", account, app.id, app.revision] as const :
    ["extensions", "business-games", account] as const;
  const [confirm, setConfirm] = useState<Confirmation>();
  const [failure, setFailure] = useState<Failure>();
  const [pending, setPending] = useState(false);
  const [opened, setOpened] = useState<Record<string, boolean>>({});
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const query = useQuery<Game[]>({
    queryKey: key, staleTime: 0, gcTime: 0, retry: false,
    refetchInterval: query => query.state.data?.some(game =>
      game.joined && game.runtime?.room && game.runtime.placements.includes(placement) &&
      (!selectedId || selectedId === game.id) && (opened[game.id] ?? !!selectedId)) ? 8_000 : 30_000,
    queryFn: async ({ signal }) => {
      try {
        return await loadGameList(account, signal, client.getQueryData<Game[]>(key), app);
      } catch (error) {
        if (!signal.aborted && readFailureStatus(error) === 409) void client.invalidateQueries({ queryKey: SESSION_QUERY_KEY });
        throw error;
      }
    },
  });
  const games = query.isFetchedAfterMount && !query.isError && !query.isPaused ? query.data : undefined;
  // Do not open a newly installed revision under an old launch card.
  const placed = games?.filter(game => (!selectedId || game.id === selectedId) &&
    (selectedRevision === undefined || game.revision === selectedRevision) &&
    (game.runtime ? game.runtime.placements.includes(placement) : placement === "profile" || placement === "bonuses"));
  useEffect(() => {
    if (games && !catalog) reconcileDrafts(games);
  }, [games,catalog]);
  // Drop the challenge as soon as the game is revoked or the snapshot no
  // longer matches. Re-enabling the same revision must not revive it.
  if (confirm && !placed?.some(game => matchesCharge(confirm, game))) setConfirm(undefined);
  if (!placed?.length) {
    if (catalog && query.isLoading) return <p role="status" className={muted}>{locale === "ru" ? "Загрузка…" : "Loading…"}</p>;
    const interrupted = query.isError && (selectedId || query.data?.some(game => game.studio?.round));
    if (selectedId && selectedRevision && games) return <p role="status" className={muted}>
      {locale === "ru" ? "Плагин изменён или отключён. Откройте раздел ещё раз."
        : "The plugin changed or was disabled. Reopen this section."}
    </p>;
    if (!interrupted && failure?.reason !== "network") return null;
    return <div className="mb-5 grid gap-2" lang={locale}>
      <p role="alert" className={muted}>{catalog ? (locale === "ru" ? "Не удалось получить приложение." : "Could not load the app.") : errors.network[locale]}</p>
      <button type="button" className={secondary} disabled={query.isFetching} onClick={() => void query.refetch()}>
        {catalog ? (locale === "ru" ? "Попробовать снова" : "Try again") :
          (locale === "ru" ? "Проверить состояние игры" : "Check game status")}
      </button>
    </div>;
  }

  async function send(command: GameCommand, source: Game) {
    if (request.current || !visible()) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setFailure(undefined);
    setConfirm(undefined);
    try {
      await client.cancelQueries({ queryKey: key });
      if (controller.signal.aborted) return;
      const response = await gameRequest(account, command, controller.signal, games);
      if (controller.signal.aborted) return;
      await client.cancelQueries({ queryKey: key });
      if (controller.signal.aborted) return;
      // A timeout can race a committed move. Refresh the list only, never
      // retry a charge or keep active controls based on a stale snapshot.
      if (!response) throw new Error("Missing game response");
      client.setQueryData(key, response.games);
      const { reason, confirmation } = response;
      if (reason === "confirm") {
        const move = command.move && source.moves[command.move - 1];
        const latest = response.games.find(row => row.id === command.id);
        if (!move || !move.cost || command.confirmation || !confirmation || !latest ||
            !matchesCharge({ command, cost: move.cost, label: move.label }, latest)) {
          setFailure({ id: command.id, reason: "stale" });
          return;
        }
        // Keep the nonce only in this live view, never in the query cache or URL.
        setConfirm({ command: { ...command, confirmation }, cost: move.cost, label: move.label });
      } else if (reason) {
        setFailure({ id: command.id, reason });
      } else if (["move", "finish", "podium"].includes(command.action)) {
        const result = response.games.find(row => row.id === command.id);
        if (result?.last || command.confirmation) {
          for (const queryKey of [subscriptionQueryKeys.root, subscriptionQueryKeys.detail, ["referrals"], ["notifications"], ["profile", "extension-points"]]) {
            void client.invalidateQueries({ queryKey });
          }
        }
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        if (readFailureStatus(error) === 409) {
          client.setQueryData(key, []);
          void client.invalidateQueries({ queryKey: SESSION_QUERY_KEY });
          return;
        }
        setFailure({ id: command.id, reason: "network" });
        await query.refetch();
      }
    } finally {
      if (!controller.signal.aborted) {
        request.current = null;
        setPending(false);
      }
    }
  }

  // A Mini App button can focus the host consent card, never join, run a
  // program or perform a move. A stale deep link leaves the profile intact.
  const focus = placement === "profile" && preferred && placed.find(item =>
    item.runtime?.platform?.fullstack && preferred === item.id + "." + item.revision);
  if (focus) placed.unshift(...placed.splice(placed.indexOf(focus), 1));
  const apps = placed.some(item => item.sdk70 ? item.app : item.runtime?.platform?.ui === "dom");
  return <section className="mb-5 grid gap-3" lang={locale}
    aria-label={apps ? (locale === "ru" ? "Приложения и игры" : "Apps and games") : (locale === "ru" ? "Игры" : "Games")}>
    {placed.map(game => {
      return <GamePanel accountId={account} embedded={!!selectedId} route={catalog && game.sdk70 ? route : undefined}
        onReadyChange={selectedId === game.id && game.joined && game.runtime?.platform?.replace &&
          game.runtime.platform.fullstack && replacement?.revision === game.revision ? replacement.onReadyChange : undefined}
        expanded={opened[game.id] ?? (!!selectedId || focus === game)} key={game.id + ":" + game.revision} game={game} locale={locale}
        onOpen={open => setOpened(previous => ({...previous, [game.id]: open}))} receivedAt={query.dataUpdatedAt}
        onPlatform={game.joined && game.runtime?.platform && game.runtime.js
          ? platformProvider({accountId:account, id:game.id, revision:game.revision},
            () => { void client.invalidateQueries({queryKey:key}); }) : undefined}
        locked={pending} onSend={command => void send(command, game)}
        confirm={confirm?.command.id === game.id ? confirm : undefined} cancel={() => setConfirm(undefined)}
        failure={failure?.id === game.id ? failure.reason : undefined} />;
    })}
  </section>;
}

function GamePanel({ accountId, embedded, route, game, locale, locked, confirm, cancel, onSend, failure, expanded, onOpen, receivedAt, onPlatform, onReadyChange }: {
  route?:string;
  onReadyChange?: (ready:boolean) => void;
  onPlatform?: PlatformProvider;
  accountId:string;
  embedded: boolean; expanded: boolean; onOpen: (open: boolean) => void; receivedAt: number;
  game: Game; locale: Locale; locked: boolean; confirm?: Confirmation; cancel: () => void;
  onSend: (command: GameCommand) => void; failure?: keyof typeof errors;
}) {
  const ru = locale === "ru";
  const app = game.sdk70 ? game.app === true : game.runtime?.platform?.ui === "dom";
  const compact = embedded && app;
  const Icon = app ? AppWindow : Gamepad2;
  const receiptPortRef = useRef<((result: RequestResult90) => void) | null>(null);
  const [selected, setSelected] = useState("");
  const subscription = game.subscriptions.find(s => s.id === (game.joined ? game.subscriptionId : selected));
  const reads = [
    ...(game.readUser ? [ru ? "возраст аккаунта в днях" : "account age in days"] : []),
    ...(game.readUser && game.runtime?.platform ? [ru ? "баланс баллов" : "points balance"] : []),
    ...(game.readSubscription ? [ru ? "дней до окончания подписки" : "days left on your subscription"] : []),
    ...(game.readSubscription && game.runtime?.platform ? [ru ? "идентификатор тарифа" : "plan identifier"] : []),
  ];
  function act(action: GameCommand["action"], move?: number) {
    if (action === "leave") setSelected("");
    onSend({ action, id: game.id, revision: game.revision, sequence: game.sequence, requestId: gameRequestId(),
      subscriptionId: game.joined ? game.subscriptionId : subscription?.id ?? null,
      ...(move !== undefined && { move }) });
  }

  return <details open={compact || expanded || undefined} className={compact
    ? "group min-w-0 px-2 text-(--brand-foreground) [overflow-wrap:anywhere]"
    : "group min-w-0 rounded-[var(--radius-card)] border border-(--color-border-soft) bg-(--color-surface) p-4 text-(--brand-foreground) [overflow-wrap:anywhere]"}
    onToggle={event => {
      if (expanded !== event.currentTarget.open) onOpen(event.currentTarget.open);
      if (!event.currentTarget.open && confirm) cancel();
    }}>
    <summary className={compact ? "hidden" : "flex min-h-11 cursor-pointer list-none items-center gap-3 focus-visible:outline-2 focus-visible:outline-(--brand-primary)"}>
      <span className="grid size-10 shrink-0 place-items-center rounded-[var(--radius-card)] bg-(--brand-primary) text-(--brand-primary-fg)">
        <Icon aria-hidden className="size-5" />
      </span>
      <span className="min-w-0 flex-1 text-sm font-semibold"><bdi>{game.title[locale]}</bdi></span>
      <ChevronDown aria-hidden className="size-4 shrink-0 group-open:rotate-180 motion-safe:transition-transform" />
    </summary>
    <div className="mt-4 grid min-w-0 gap-4 motion-safe:animate-in motion-safe:fade-in" aria-busy={locked}>
      {!game.arena?.round && !game.studio?.round && <p dir="auto" className={muted}>{game.message[locale]}</p>}
      {!game.joined ? <>
        {game.requiresSubscription && <label className="grid min-w-0 gap-2 text-sm font-medium">
          {app ? (ru ? "Подписка для приложения" : "Subscription for this app") :
            (ru ? "Подписка для игры" : "Subscription for this game")}
          <span className="relative block min-w-0">
            <select className="min-h-11 w-full min-w-0 appearance-none truncate rounded-[var(--radius-card)] border border-(--color-border-soft) bg-(--color-surface-high) pl-3 pr-9 text-base text-(--brand-foreground) focus-visible:outline-2 focus-visible:outline-(--brand-primary)"
              disabled={locked || !game.subscriptions.length} value={subscription?.id ?? ""}
              onChange={event => setSelected(event.target.value)}>
              <option value="">{game.subscriptions.length
                ? (ru ? "Выберите подписку" : "Choose a subscription")
                : (ru ? "Нет подходящих подписок" : "No eligible subscriptions")}</option>
              {game.subscriptions.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <ChevronDown aria-hidden className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2" />
          </span>
        </label>}
        <div className={muted + " space-y-1"}>
          {!app && <p>{ru ? "Игра сохранит ваш прогресс." : "This game saves your progress."}</p>}
          {game.runtime && <p>{ru ? "Интерфейс плагина откроется в изолированном окне. Не вводите там пароли или коды."
            : "The plugin opens in a sandbox. Never enter passwords or codes there."}</p>}
          {!!game.runtime?.rooms && <p>{ru ? "Серверный модуль игры может передавать игровые данные другим участникам общей комнаты."
            : "The game’s server module can share gameplay data with other participants in your room."}</p>}
          {game.runtime?.platform && <p>{ru ? "Плагин может хранить данные ваших действий на сервере сервиса."
            : "This plugin may store activity data on the service’s server."}</p>}
          {game.runtime?.platform?.shared && <p>{ru ? "Общие данные плагина могут видеть другие участники."
            : "Other participants can see shared plugin data."}</p>}
          {game.runtime?.platform?.checkout && <p>{ru ? "Плагин может реагировать на начало покупки или продления ещё до оплаты."
            : "This plugin can respond when you start a purchase or renewal, before payment."}</p>}
          {!!game.runtime?.platform?.integrations?.length && <p>{ru
            ? "Отправленные поля формы будут переданы внешнему сервису."
            : "Submitted form fields will be sent to an external service."} <bdi>{game.runtime.platform.integrations.join(", ")}</bdi></p>}
          {!!game.runtime?.platform?.webhookEvents?.length && <p>{ru ? "События для внешнего сервиса — " : "Events sent to the external service — "}
            {game.runtime.platform.webhookEvents.map(event => sharedEvents[event][locale]).join(", ")}.</p>}
          {game.runtime?.platform?.webhook && !game.runtime.platform.webhookEvents?.length && <p>{ru ? "О выбранных событиях оператор может отправлять уведомления во внешнюю систему."
            : "The operator can notify an external service of selected events."}</p>}
          {!!reads.length && <p>{app ? (ru ? "Приложение получит " : "The app will receive ") :
            (ru ? "Игра получит " : "The game will receive ")}{reads.join(", ")}.</p>}
          {!!game.events.length && <p>{app ? (ru ? "События для приложения — " : "App events — ") :
            (ru ? "События для игры — " : "Game events — ")}{game.events.map(e => events[e][locale]).join(", ")}.</p>}
          {game.moves.some(m => m.cost > 0) && <p>{ru ? "Ходы за баллы потребуют отдельного подтверждения." : "Spending points requires a separate confirmation."}</p>}
        </div>
        <button type="button" className={primary} disabled={locked || (game.requiresSubscription && !subscription)}
          onClick={() => act("join")}>{app ? (ru ? "Разрешить доступ" : "Allow access") :
            (ru ? "Присоединиться" : "Join game")}</button>
      </> : <>
        {game.forms80 && <Suspense fallback={null}><Forms80 receiptPortRef={receiptPortRef} key={accountId+":"+game.sequence}
          scope={{accountId,id:game.id,revision:game.revision,sequence:game.sequence}} locale={locale} /></Suspense>}
        {game.subscriptionId && <p className="text-sm font-medium"><bdi>{subscription?.name ?? (ru ? "Проверьте подписку" : "Check subscription")}</bdi></p>}
        {!app && !game.arena?.round && !game.studio?.round && <dl key={game.sequence} className="grid grid-cols-3 gap-2 motion-safe:animate-in motion-safe:fade-in">
          {game.state.map((value, i) => <div key={i} className="min-w-0 rounded-[var(--radius-card)] bg-(--color-surface-high) px-2 py-3 text-center">
            <dt className="text-xs text-(--brand-muted-foreground)"><bdi>{game.labels[i][locale]}</bdi></dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums text-(--brand-ink-text)">{value.toLocaleString(locale)}</dd>
          </div>)}
        </dl>}
        {(!app || game.points !== null) && <div className="flex flex-wrap justify-between gap-2 text-sm tabular-nums" aria-live="polite">
          <span>{game.arena || game.studio ? (ru ? "Осталось серий" : "Rounds left") : (ru ? "Осталось ходов" : "Turns left")} · {game.remaining}</span>
          {game.points !== null && <span>{ru ? "Баланс баллов" : "Point balance"} · {game.points.toLocaleString(locale)}</span>}
        </div>}
        {game.runtime && (game.runtime.js ? expanded && <RuntimeBoundary locale={locale}><Suspense fallback={null}>
          <div className="min-w-0" hidden={!!confirm && !!game.runtime.platform}>
          <Runtime40 receiptPortRef={receiptPortRef} key={JSON.stringify(game.runtime.platform)} app={game.runtime} locale={locale} state={game.state}
            remaining={game.remaining} onPlatform={onPlatform}
            application={game.sdk70 ? !!game.app : undefined} initialRoute={route} onReadyChange={onReadyChange}
            paidMoves={game.moves.flatMap((move, i) => move.cost ? [i + 1] : [])}
            sequence={game.sequence} locked={locked || !!confirm} moveCount={game.moves.length} receivedAt={receivedAt}
            onMove={(move, values) => onSend({
              action:"move", id:game.id, revision:game.revision, sequence:game.sequence, move,
              subscriptionId:game.subscriptionId, requestId:gameRequestId(), values,
              ...(game.runtime?.room && {roomVersion:game.runtime.room.version}),
            })} />
          </div>
        </Suspense></RuntimeBoundary> : <p role="status" className={muted}>{app ?
          (ru ? "Доступ к приложению приостановлен. Проверьте подписку." : "App access is paused. Check your subscription.") : ru
          ? "Доступ к игре приостановлен. Проверьте подписку и условия участия."
          : "Game access is paused. Check your subscription and eligibility."}</p>)}
        {game.studio ? <Suspense fallback={<p role="status" className={muted}>{ru ? "Подготовка поля…" : "Loading board…"}</p>}>
          <GameStudio studio={game.studio} gameId={game.id} revision={game.revision} locale={locale}
            remaining={game.remaining} pending={locked}
            start={sceneId => onSend({ action: "start", sceneId, id: game.id, revision: game.revision,
              subscriptionId: game.subscriptionId, sequence: game.sequence, requestId: gameRequestId() })}
            finish={(roundId, samples) => onSend({ action: "finish", id: game.id, revision: game.revision,
              subscriptionId: game.subscriptionId, sequence: game.sequence, requestId: gameRequestId(), roundId, samples })}
            claim={() => act("podium")} />
        </Suspense> : game.arena ? <Arcade arena={game.arena} ru={ru} remaining={game.remaining} pending={locked}
          start={() => act("start")} claim={() => act("podium")}
          finish={(roundId, samples) => onSend({ action: "finish", id: game.id, revision: game.revision,
            subscriptionId: game.subscriptionId, sequence: game.sequence, requestId: gameRequestId(), roundId, samples })} />
          : confirm ? <div className="grid gap-3 rounded-[var(--radius-card)] border border-(--brand-primary) p-3" role="group">
          <p role="alert">{ru ? "Списать баллы за ход" : "Spend points on"} «<bdi>{confirm.label[locale]}</bdi>»?</p>
          <button type="button" className={secondary} disabled={locked} onClick={cancel}>{ru ? "Отмена" : "Cancel"}</button>
          <button type="button" className={primary} disabled={locked || !game.remaining || (game.points !== null && game.points < confirm.cost)}
            onClick={() => onSend(confirm.command)}>{ru ? "Подтвердить списание" : "Confirm charge"} · {pointCost(confirm.cost, locale)}</button>
        </div> : game.runtime ? null : game.board ? <MoveBoard game={game} locked={locked} locale={locale}
          cost={amount => pointCost(amount, locale)} move={move => act("move", move)} /> :
          <div className="grid min-w-0 gap-2 sm:grid-cols-2">
          {game.moves.map((move, index) => <button key={index} type="button"
            className={move.cost ? secondary : primary}
            disabled={locked || !game.remaining || (move.cost > 0 && game.points !== null && move.cost > game.points)}
            onClick={() => act("move", index + 1)}>
            <bdi>{move.label[locale]}</bdi>{move.cost > 0 && <span> · {pointCost(move.cost, locale)}</span>}
          </button>)}
        </div>}
        {game.runtime?.league && game.runtime.tournament && expanded && <Suspense fallback={null}>
          <GameSeason locale={locale} pending={locked} claim={() => act("podium")}
            studio={{ ...game.runtime.league, config: { tournament: game.runtime.tournament, scenes: [] },
              serverNow: game.runtime.serverNow }} />
        </Suspense>}
        {game.last && <div className="flex items-start gap-2 rounded-[var(--radius-card)] bg-(--color-surface-high) p-3 text-sm">
          <Gift aria-hidden className="size-5 shrink-0 text-(--brand-ink-text)" />
          <div className="min-w-0"><p className={muted}>{ru ? "Последняя награда" : "Last reward"}</p>
            <bdi>{game.last.label[locale]}</bdi>
            <p className="font-semibold tabular-nums">{awardDetail(game.last, locale)}</p>
            {game.last.promoCode && <>
              <p><code className="select-all break-all">{game.last.promoCode}</code></p>
              <p className={muted}>{ru ? "Код сохранён в уведомлениях. Срок действия — 30 дней." :
                "Saved in your notifications. The code is valid for 30 days."}</p>
            </>}
          </div>
        </div>}
        {!!game.leaders.length && <details>
          <summary className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium">
            <Trophy aria-hidden className="size-4" />{game.studio?.config.tournament || game.runtime?.tournament ? (ru ? "Общий рейтинг" : "All-time leaderboard") : (ru ? "Рейтинг" : "Leaderboard")}
          </summary>
          <ol className="space-y-2 text-sm">
            {game.leaders.map(({ rank, score, self }) => <li key={rank} className="flex justify-between gap-3 tabular-nums">
              <span>#{rank} {self && (ru ? "· Вы" : "· You")}</span><strong>{score.toLocaleString(locale)}</strong>
            </li>)}
          </ol>
        </details>}
        {game.requiresSubscription && <p className={muted}>{app ?
          (ru ? "Чтобы сменить подписку, отзовите доступ и выберите другую." : "Revoke access to select a different subscription.") :
          ru ? "Для смены подписки выйдите из игры и присоединитесь снова. Прогресс и лимиты сохранятся." :
          "To switch subscriptions, leave and rejoin. Progress and limits are preserved."}</p>}
        <button type="button" disabled={locked} className={secondary} onClick={() => {
          if (!game.forms80 || window.confirm(ru
            ? "Отозвать доступ и удалить содержимое заявок на рассмотрении? Переданные копии останутся у получателей."
            : "Revoke access and erase pending request contents? Copies already sent will remain with recipients.")) act("leave");
        }}>
          {app ? (ru ? "Отозвать доступ" : "Revoke access") : (ru ? "Выйти из игры" : "Leave game")}
        </button>
      </>}
      {failure && <p role="alert" className={muted}>{app && game.sdk70 && !["subscription","paid"].includes(failure)
          ? (ru ? "Действие недоступно. Проверьте условия и обновите приложение." : "Action unavailable. Check your eligibility and reload the app.")
          : errors[failure][locale]}</p>}
    </div>
  </details>;
}
