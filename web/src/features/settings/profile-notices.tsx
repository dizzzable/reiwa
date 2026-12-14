import { useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { CircleCheck, Info, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { getProfileNotices } from "@/lib/api-client/profile";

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
            <div className="min-w-0 space-y-1 text-sm [overflow-wrap:anywhere]">
              <h2 className="font-semibold text-(--brand-foreground)" dir="auto">
                <span className="sr-only">{t(`settings.noticeTone.${card.tone}`)}: </span>
                {card.title[locale]}
              </h2>
              <p className="whitespace-pre-wrap leading-relaxed text-(--brand-muted-foreground)" dir="auto">
                {card.message[locale]}
              </p>
            </div>
          </article>
        );
      })}
    </section>
  );
}
