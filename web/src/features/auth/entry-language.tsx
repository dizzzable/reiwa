import { useTranslation } from 'react-i18next'
import { languageOptionsFor, chooseLocale } from '@/i18n/locale-choice'
import { cn } from '@/lib/utils'

export function EntryLanguage({ locales }: { locales?: readonly string[] }) {
  const { t, i18n } = useTranslation()
  const languages = languageOptionsFor(locales ?? [])
  if (languages.length < 2) return null
  return (
    <div role="group" aria-label={t('settings.language')}
      className="mb-3 flex self-end rounded-(--radius-pill) border border-(--color-border-soft) bg-(--color-surface-high) p-0.5">
      {languages.map(({ code, labelKey }) => {
        const active = i18n.language.startsWith(code)
        return <button key={code} type="button" lang={code} aria-pressed={active}
          aria-label={t(labelKey, { lng: code })} onClick={() => chooseLocale(code, i18n)}
          className={cn('min-h-11 min-w-11 rounded-(--radius-pill) text-xs font-semibold motion-safe:transition-transform motion-safe:active:scale-95 focus-visible:outline-2 focus-visible:outline-(--brand-ink-text)',
            active ? 'bg-(--brand-primary) text-(--brand-primary-fg)' : 'text-(--brand-foreground)')}>
          {code.toUpperCase()}
        </button>
      })}
    </div>
  )
}
