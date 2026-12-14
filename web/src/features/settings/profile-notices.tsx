import { useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { CircleCheck, Info, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { getProfileNotices, type ProfileNotice } from "@/lib/api-client/profile";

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

export function ProfileNotices() {
  const visible = useSyncExternalStore(subscribe, canRefresh, () => false);
  return visible ? <LiveNotices /> : null;
}

function LiveNotices() {
  const { t, i18n } = useTranslation();
  const locale = i18n.language.startsWith("ru") ? "ru" : "en";
  const query = useQuery({
    queryKey: ["profile", "extension-cards"],
    queryFn: ({ signal }) => getProfileNotices(signal),
    gcTime: 0,
    staleTime: 0,
    retry: false,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });
  if (!query.isFetchedAfterMount || query.isError || query.isPaused || !query.data?.length) return null;

  return (
    <section aria-label={t("settings.serviceNotices")}
      className="mb-6 grid min-w-0 gap-3 @2xl:grid-cols-2">
      {query.data.map(card => {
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
              <p className="whitespace-pre-wrap leading-relaxed text-(--brand-muted-foreground)" dir="auto">
                {card.message[locale]}
              </p>
              {card.blocks && <NoticeBlocks blocks={card.blocks} locale={locale} />}
            </div>
          </article>
        );
      })}
    </section>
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
