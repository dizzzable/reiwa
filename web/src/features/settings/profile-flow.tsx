import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Flag, Gamepad2, RotateCcw, Trophy } from "lucide-react";
import { useTranslation } from "react-i18next";
import { getExtensionFlow, type ProfileModule } from "@/lib/api-client/profile";

export function ProfileFlow({ card, locale }: { card: ProfileModule; locale: "ru" | "en" }) {
  const { t } = useTranslation();
  const [path, setPath] = useState<number[]>([]);
  const query = useQuery({
    queryKey: ["profile", "extension-flow", card.id, card.revision, path],
    queryFn: ({ signal }) => getExtensionFlow(card, path, signal),
    gcTime: 0,
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const step = query.isError || query.isPaused || query.isFetching ? null : query.data;
  const Icon = step?.done ? (step.passed ? Trophy : Flag) : Gamepad2;
  return (
    <article lang={locale} className="mx-auto grid w-full max-w-xl gap-5 rounded-[var(--radius-card)] border border-(--color-border-soft) bg-(--color-surface) p-5 text-(--brand-foreground) [overflow-wrap:anywhere] sm:p-7">
      <header className="grid gap-3">
        <div className="flex items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-[var(--radius-card)] bg-(--brand-primary) text-(--brand-primary-fg)">
            <Icon aria-hidden className="size-6" />
          </span>
          <h1 className="text-xl font-semibold tracking-tight" dir="auto">{card.title[locale]}</h1>
        </div>
        <p dir="auto" className="whitespace-pre-wrap text-sm leading-relaxed text-(--brand-muted-foreground)">
          <span className="sr-only">{t(`settings.noticeTone.${card.tone}`)}: </span>{card.message[locale]}
        </p>
      </header>
      <div aria-live="polite" aria-busy={query.isFetching} className="grid gap-4 border-t border-(--color-border-soft) pt-5">
        {!step ? (
          <>
            <p>{t(query.isFetching ? "settings.extensionPage.loading" : "settings.extensionPage.unavailable")}</p>
            {!query.isFetching && (
              <button type="button" className="min-h-11 rounded-[var(--radius-pill)] bg-(--color-surface-high) px-4 font-medium"
                onClick={() => void query.refetch()}>{t("settings.flow.retry")}</button>
            )}
          </>
        ) : step.done ? (
          <>
            <h2 className="text-lg font-semibold">{t(step.passed ? "settings.flow.win" : "settings.flow.lose")}</h2>
            <p className="text-2xl font-semibold tabular-nums">{t("settings.flow.score", { score: step.score, total: step.total })}</p>
            <button type="button" onClick={() => setPath([])}
              className="flex min-h-12 items-center justify-center gap-2 rounded-[var(--radius-pill)] bg-(--brand-primary) px-4 py-2 font-semibold text-(--brand-primary-fg)">
              <RotateCcw aria-hidden className="size-4" />{t("settings.flow.again")}
            </button>
          </>
        ) : (
          <>
            <div className="text-xs font-semibold uppercase tracking-wider text-(--brand-ink-text)">
              {t("settings.flow.step", { number: path.length + 1 })}
            </div>
            <h2 className="text-base font-semibold leading-relaxed" dir="auto">{step.text[locale]}</h2>
            <div className="grid gap-2">
              {step.choices.map((choice, index) => (
                <button key={index} type="button" onClick={() => setPath([...path, index])}
                  className="flex min-h-12 items-center gap-3 rounded-[var(--radius-card)] border border-(--color-border-soft) bg-(--color-surface-high) px-3 py-3 text-start text-sm font-medium hover:border-(--brand-primary) focus-visible:outline-(--brand-primary)">
                  <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-[var(--radius-pill)] bg-(--brand-primary) font-semibold text-(--brand-primary-fg)">{index + 1}</span>
                  <bdi className="min-w-0 flex-1">{choice[locale]}</bdi><ChevronRight aria-hidden className="size-4 shrink-0" />
                </button>
              ))}
            </div>
          </>
        )}
      </div>
      <footer className="text-sm text-(--brand-muted-foreground)">{t("settings.flow.goal", { percent: card.passPercent })}</footer>
    </article>
  );
}
