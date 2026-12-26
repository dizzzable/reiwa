import { Link } from "react-router";
import { lazy, Suspense, useState, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Copy, CircleCheck, Info, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ProfileCompute } from "./profile-compute";
import { ProfileFlow } from "./profile-flow";
import { useSession } from "@/hooks/use-session";
import { getExtensionPoints, getProfileNotices, type ProfileNotice } from "@/lib/api-client/profile";

// Basic notices need neither the quest dialog nor the platform policy reader.
const ActionButtons = lazy(() => import("./profile-actions"));

function ProfileActions({ actions }: { actions: NonNullable<ProfileNotice["actions"]> }) {
  return <Suspense fallback={null}><ActionButtons actions={actions} /></Suspense>;
}

const icons = { info: Info, success: CircleCheck, warning: TriangleAlert };

function subscribe(onChange: () => void) {
  document.addEventListener("visibilitychange", onChange);
  window.addEventListener("offline", onChange);
  window.addEventListener("online", onChange);
  return () => {
    document.removeEventListener("visibilitychange", onChange);
    window.removeEventListener("offline", onChange);
    window.removeEventListener("online", onChange);
  };
}

function canRefresh() {
  return navigator.onLine && !document.hidden;
}

export function ProfileNotices({ pageId }: { pageId?: string }) {
  const { i18n } = useTranslation();
  const locale = i18n.language.startsWith("ru") ? "ru" : "en";
  const visible = useSyncExternalStore(subscribe, canRefresh, () => false);
  if (visible) return <LiveNotices pageId={pageId} locale={locale} />;
  return pageId === undefined ? null : <ExtensionPage card={undefined} loading={false} locale={locale} />;
}

function LiveNotices({ pageId, locale }: { pageId: string | undefined; locale: "ru" | "en" }) {
  const { t } = useTranslation();
  const query = useQuery({
    queryKey: ["profile", "extension-cards"],
    queryFn: ({ signal }) => getProfileNotices(signal),
    gcTime: 0,
    staleTime: 0,
    retry: false,
    // An open calculator is revision-bound. Unmount its pending request and
    // output quickly on update or removal, without polling inactive profiles.
    refetchInterval: state => pageId && state.state.data?.some(card =>
      card.id === pageId && card.component === "compute") ? 5_000 : 30_000,
    refetchOnWindowFocus: true,
  });
  const cards = query.isFetchedAfterMount && !query.isError && !query.isPaused ? query.data : undefined;
  const modules = cards?.filter(card => card.component !== "notice");
  const tabs = modules?.length ? (
    <nav aria-label={t("settings.flow.tabs")} className="mb-5 flex flex-wrap gap-2" lang={locale}>
      {[{ id: undefined, label: t("settings.flow.profile") }, ...modules.map(card => ({
        id: card.id, label: card.title[locale],
      }))].map(({ id, label }) => (
        <Link key={id ?? "profile"} to={id ? "/settings?extensionPage=" + encodeURIComponent(id) : "/settings"}
          aria-current={pageId === id ? "page" : undefined}
          className="flex min-h-11 min-w-0 items-center rounded-[var(--radius-pill)] bg-(--color-surface-high) px-4 py-2 text-sm font-medium text-(--brand-foreground) [overflow-wrap:anywhere] aria-[current=page]:bg-(--brand-primary) aria-[current=page]:text-(--brand-primary-fg)">
          <bdi>{label}</bdi>
        </Link>
      ))}
    </nav>
  ) : null;
  if (pageId !== undefined) {
    const card = cards?.find(item => item.id === pageId);
    if (card?.component === "compute") {
      return <>{tabs}<ProfileCompute key={card.id + ":" + card.revision} card={card} locale={locale} /></>;
    }
    if (card?.component === "flow") {
      return <>{tabs}<ProfileFlow key={card.id + ":" + card.revision} card={card} locale={locale} /></>;
    }
    return <ExtensionPage card={card} loading={query.isFetching && !query.isFetchedAfterMount} locale={locale} />;
  }
  const notices = cards?.filter(card => card.component === "notice");
  if (!notices?.length) return tabs;

  return (
    <>
      {tabs}
      <NoticeList notices={notices} locale={locale} />
    </>
  );
}

export function NoticeList({ notices, locale, inline }: {
  notices: ProfileNotice[]; locale: "ru" | "en"; inline?: boolean
}) {
  const { t } = useTranslation();
  return (
      <section aria-label={t("settings.serviceNotices")}
        className="mb-6 grid min-w-0 gap-3 @2xl:grid-cols-2">
        {notices.map(card => {
          const Icon = icons[card.tone];
          return (
            <article key={card.id} lang={locale}
              className="flex min-w-0 items-start gap-3 rounded-[var(--radius-card)] border border-(--color-border-soft) bg-(--color-surface) p-4 only:col-span-full">
              <span className="grid size-9 shrink-0 place-items-center rounded-[var(--radius-pill)] bg-(--color-surface-high) text-(--brand-ink-text)">
                <Icon aria-hidden className="size-5" />
              </span>
              <div className="min-w-0 flex-1 space-y-1 text-sm text-(--brand-foreground) [overflow-wrap:anywhere]">
                <h2 className="font-semibold text-(--brand-foreground)" dir="auto">
                  <span className="sr-only">{t(`settings.noticeTone.${card.tone}`)}: </span>
                  {card.title[locale]}
                </h2>
                {card.page && <PageImage image={card.page.image} locale={locale} />}
                <p className="whitespace-pre-wrap leading-relaxed text-(--brand-muted-foreground)" dir="auto">
                  {card.message[locale]}
                </p>
                {card.pointsGoal && <PointsGoal id={card.id} goal={card.pointsGoal} locale={locale} />}
                {card.blocks && <NoticeBlocks blocks={card.blocks} locale={locale} />}
                {card.actions && <ProfileActions actions={card.actions} />}
                {card.page && (inline ? (
                  <details className="pt-2">
                    <summary className="cursor-pointer py-2 font-semibold">{card.page.label[locale]}</summary>
                    <h3 className="font-semibold">{card.page.title[locale]}</h3>
                    <p className="whitespace-pre-wrap">{card.page.message[locale]}</p>
                    {card.page.blocks && <NoticeBlocks blocks={card.page.blocks} locale={locale} />}
                    {card.page.code && <VisibleCode key={card.page.code} code={card.page.code} />}
                  </details>
                ) : (
                  <Link to={"/settings?extensionPage=" + encodeURIComponent(card.id)}
                    className="mt-3 flex min-h-11 items-center justify-between gap-2 rounded-[var(--radius-pill)] bg-(--brand-primary) px-4 py-2 font-medium text-(--brand-primary-fg)">
                    <bdi>{card.page.label[locale]}</bdi><ArrowRight aria-hidden className="size-4 shrink-0" />
                  </Link>
                ))}
              </div>
            </article>
          );
        })}
      </section>
  );
}

function PointsGoal({ id, goal, locale }: {
  id: string;
  goal: NonNullable<ProfileNotice["pointsGoal"]>;
  locale: "ru" | "en";
}) {
  const { t } = useTranslation();
  const { session } = useSession();
  const accountId = session?.isBlocked ? undefined : session?.id;
  const query = useQuery({
    queryKey: ["profile", "extension-points", accountId],
    enabled: !!accountId,
    queryFn: ({ signal }) => accountId ? getExtensionPoints(accountId, signal) : null,
    gcTime: 0,
    staleTime: 0,
    retry: false,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });
  const data = accountId && query.isFetchedAfterMount && !query.isError && !query.isPaused ? query.data : null;
  if (!data?.ids.includes(id)) {
    return <p role="status" className="pt-2 text-xs text-(--brand-muted-foreground)">
      {t(query.isFetching ? "settings.pointsGoal.loading" : "settings.pointsGoal.unavailable")}
    </p>;
  }

  const { points } = data;
  const reached = points >= goal.target;
  const percent = Math.min(100, Math.max(0, Math.floor(100 * points / goal.target)));
  const format = new Intl.NumberFormat(locale);
  const label = t("settings.pointsGoal.balance");
  const amount = format.format(points) + " / " + format.format(goal.target);
  return (
    <div className="my-3 grid gap-2 rounded-[var(--radius-card)] bg-(--color-surface-high) p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="text-xs text-(--brand-muted-foreground)">{label}</span>
        <strong className="text-lg tabular-nums" dir="ltr">{amount}</strong>
      </div>
      <div role="progressbar" aria-label={label} aria-valuenow={percent} aria-valuetext={amount}
        className="h-2 overflow-hidden rounded-[var(--radius-pill)] bg-(--color-border-soft)">
        <div className="h-full rounded-[var(--radius-pill)] bg-(--brand-primary)" style={{ width: percent + "%" }} />
      </div>
      <p className="flex items-center gap-1 text-xs font-medium text-(--brand-ink-text)">
        {reached && <CircleCheck aria-hidden className="size-4" />}
        {reached ? t("settings.pointsGoal.reached") :
          t("settings.pointsGoal.remaining", { amount: format.format(goal.target - points) })}
      </p>
      <p className="whitespace-pre-wrap leading-relaxed" dir="auto">{(reached ? goal.reached : goal.below)[locale]}</p>
    </div>
  );
}

function NoticeBlocks({ blocks, locale }: {
  blocks: NonNullable<ProfileNotice["blocks"]>
  locale: "ru" | "en"
}) {
  return (
    <div className="grid min-w-0 gap-3 pt-2">
      {blocks.map((block, index) => {
        const key = index + JSON.stringify(block);
        if (block.type === "list") {
          return (
            <ul key={key} className="list-disc space-y-1 ps-5 marker:text-(--brand-ink-text)">
              {block.items.map((item, i) => <li key={i + item[locale]} dir="auto">{item[locale]}</li>)}
            </ul>
          );
        }
        const label = block.label[locale];
        if (block.type === "details") {
          return (
            <details key={key} className="rounded-[var(--radius-card)] bg-(--color-surface-high) px-3">
              <summary className="cursor-pointer py-3 font-medium focus-visible:outline-2" dir="auto">{label}</summary>
              <p className="whitespace-pre-wrap pb-3 leading-relaxed text-(--brand-muted-foreground)" dir="auto">{block.body[locale]}</p>
            </details>
          );
        }
        if (block.type === "metric") {
          return (
            <dl key={key} className="flex flex-wrap items-baseline justify-between gap-x-3">
              <dt className="text-(--brand-muted-foreground)" dir="auto">{label}</dt>
              <dd className="text-lg font-semibold tabular-nums" dir="auto">{block.value[locale]}</dd>
            </dl>
          );
        }
        return (
          <div key={key} className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <bdi>{label}</bdi>
              <span className="font-semibold tabular-nums">{block.percent}%</span>
            </div>
            <div role="progressbar" aria-label={label} aria-valuenow={block.percent}
              className="h-2 overflow-hidden rounded-[var(--radius-pill)] bg-(--color-surface-high)">
              <div className="h-full rounded-[var(--radius-pill)] bg-(--brand-primary)" style={{ width: block.percent + "%" }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function PageImage({ image, locale }: {
  image: NonNullable<ProfileNotice["page"]>["image"];
  locale: "ru" | "en";
}) {
  return image ? (
    <img alt={image.alt[locale]} src={"data:image/png;base64," + image.png}
      className="mx-auto my-2 max-h-64 max-w-full rounded-[var(--radius-card)] object-contain" />
  ) : null;
}

function ExtensionPage({ card, loading, locale }: {
  card: ProfileNotice | undefined;
  loading: boolean;
  locale: "ru" | "en";
}) {
  const { t } = useTranslation();
  const page = card?.page;
  return (
    <section lang={locale} className="mx-auto grid min-w-0 max-w-xl gap-4 px-4 pt-[calc(1rem+var(--page-safe-top))] pb-6 text-(--brand-foreground)">
      <Link to="/settings" replace className="inline-flex min-h-11 items-center gap-2 justify-self-start text-sm">
        <ArrowLeft aria-hidden className="size-4" />{t("settings.extensionPage.back")}
      </Link>
      {card && page ? (
        <article className="grid min-w-0 gap-3 rounded-[var(--radius-card)] border border-(--color-border-soft) bg-(--color-surface) p-5 text-sm [overflow-wrap:anywhere]">
          <p className="text-xs text-(--brand-muted-foreground)" dir="auto">{card.title[locale]}</p>
          <h1 className="text-xl font-semibold tracking-tight" dir="auto">{page.title[locale]}</h1>
          <PageImage image={page.image} locale={locale} />
          <p className="whitespace-pre-wrap leading-relaxed text-(--brand-muted-foreground)" dir="auto">{page.message[locale]}</p>
          {card.pointsGoal && <PointsGoal id={card.id} goal={card.pointsGoal} locale={locale} />}
          {page.blocks && <NoticeBlocks blocks={page.blocks} locale={locale} />}
          {page.code && <VisibleCode key={page.code} code={page.code} />}
          {card.actions && <ProfileActions actions={card.actions} />}
        </article>
      ) : <p role="status">{t(loading ? "settings.extensionPage.loading" : "settings.extensionPage.unavailable")}</p>}
    </section>
  );
}

function VisibleCode({ code }: { code: string }) {
  const { t } = useTranslation();
  const [result, setResult] = useState<"copied" | "failed" | null>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setResult("copied");
    } catch {
      setResult("failed");
    }
  }
  return (
    <div className="space-y-2 rounded-[var(--radius-card)] border border-(--color-border-soft) p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <code dir="ltr" className="select-all font-semibold tracking-wide">{code}</code>
        <button type="button" onClick={copy}
          className="flex min-h-11 items-center gap-2 rounded-[var(--radius-pill)] bg-(--brand-primary) px-4 font-medium text-(--brand-primary-fg)">
          <Copy aria-hidden className="size-4" />{t("settings.extensionPage.copy")}
        </button>
      </div>
      <span role="status" className="text-xs">{result && t(`settings.extensionPage.${result}`)}</span>
    </div>
  );
}
