import { useEffect, useRef, useState } from "react";
import { Calculator } from "lucide-react";
import { useTranslation } from "react-i18next";
import { getExtensionCompute, type ProfileTool } from "@/lib/api-client/profile";

export function ProfileCompute({ card, locale }: { card: ProfileTool; locale: "ru" | "en" }) {
  const { t } = useTranslation();
  const { compute } = card;
  const [values, setValues] = useState(() => compute.inputs.map(field => String(field.initial)));
  const [results, setResults] = useState<number[] | null>();
  const [pending, setPending] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const inputs = values.map(Number);
  const invalid = compute.inputs.map(({ min, max }, i) =>
    !values[i] || !Number.isInteger(inputs[i]) || inputs[i] < min || inputs[i] > max);
  const disabled = pending || invalid.some(Boolean);

  async function submit() {
    if (disabled || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setResults(undefined);
    setPending(true);
    try {
      const next = await getExtensionCompute(card, inputs, controller.signal);
      if (!controller.signal.aborted) setResults(next);
    } catch {
      if (!controller.signal.aborted) setResults(null);
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }

  return (
    <article lang={locale} className="mx-auto grid w-full min-w-0 max-w-xl gap-5 rounded-[var(--radius-card)] border border-(--color-border-soft) bg-(--color-surface) p-5 text-(--brand-foreground) [overflow-wrap:anywhere] sm:p-7">
      <header className="grid gap-3">
        <div className="flex items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-[var(--radius-card)] bg-(--brand-primary) text-(--brand-primary-fg)">
            <Calculator aria-hidden className="size-6" />
          </span>
          <h1 className="min-w-0 text-xl font-semibold tracking-tight" dir="auto">{card.title[locale]}</h1>
        </div>
        <p dir="auto" className="whitespace-pre-wrap text-sm leading-relaxed text-(--brand-muted-foreground)">
          <span className="sr-only">{t(`settings.noticeTone.${card.tone}`)}: </span>{card.message[locale]}
        </p>
      </header>
      <form className="grid min-w-0 gap-4" noValidate onSubmit={event => { event.preventDefault(); void submit(); }}>
        {compute.inputs.map(({ min, max, label }, i) => (
          <label key={i} className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(6rem,36%)] items-center gap-3">
            <span className="grid gap-1 text-sm font-medium">
              <bdi>{label[locale]}</bdi>
              <span className="text-xs font-normal text-(--brand-muted-foreground)">{min} … {max}</span>
            </span>
            <input type="number" step={1} min={min} max={max} inputMode={min < 0 ? "text" : "numeric"}
              value={values[i]} disabled={pending} aria-invalid={invalid[i]}
              className="min-h-11 w-full min-w-0 rounded-[var(--radius-card)] border border-(--color-border-soft) bg-(--color-surface-high) px-3 text-right text-base font-semibold tabular-nums focus-visible:outline-2 focus-visible:outline-(--brand-primary)"
              onChange={event => {
                setResults(undefined);
                setValues(values.map((value, j) => i === j ? event.target.value : value));
              }} />
          </label>
        ))}
        {invalid.some(Boolean) && <p role="alert" className="text-sm">{t("settings.compute.invalid")}</p>}
        <button type="submit" disabled={disabled}
          className="min-h-12 rounded-[var(--radius-pill)] bg-(--brand-primary) px-4 py-3 font-semibold text-(--brand-primary-fg) disabled:opacity-60">
          {pending ? t("settings.compute.pending") : compute.action[locale]}
        </button>
      </form>
      {results === null && <p role="alert" className="text-sm">{t("settings.compute.failed")}</p>}
      <div aria-live="polite">
        {results && <dl aria-label={t("settings.compute.results")} className="grid gap-3 rounded-[var(--radius-card)] bg-(--color-surface-high) p-4">
          {results.map((value, i) => (
            <div key={i} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <dt className="text-sm text-(--brand-muted-foreground)">{compute.outputs[i].label[locale]}</dt>
              <dd className="font-semibold tabular-nums text-(--brand-ink-text)">
                {compute.outputs[i].labels?.[value][locale] ?? value.toLocaleString(locale)}
              </dd>
            </div>
          ))}
        </dl>}
      </div>
    </article>
  );
}
