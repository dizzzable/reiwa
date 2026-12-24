import { ChevronDown, KeyRound, UserPlus } from 'lucide-react'
import { useTranslation } from 'react-i18next'

export function EntryFormToggle({ register, expanded, toggle }: {
  register?: boolean; expanded: boolean; toggle: () => void
}) {
  const { t, i18n } = useTranslation()
  const ru = i18n.language.startsWith('ru')
  const Icon = register ? UserPlus : KeyRound
  return (
    <>
    <div aria-hidden className="mt-4 flex items-center gap-3 text-xs text-(--brand-muted-foreground)">
      <span className="h-px flex-1 bg-(--color-border-soft)" />{ru ? 'или' : 'or'}<span className="h-px flex-1 bg-(--color-border-soft)" />
    </div>
    <button type="button" className="mt-4 flex min-h-11 w-full items-center gap-2 rounded-[var(--radius-pill)] border border-(--color-border-soft) px-4 text-sm font-medium text-(--brand-foreground)"
      aria-controls="entry-credentials" aria-expanded={expanded} onClick={toggle}>
      <Icon aria-hidden className="size-4" />
      <span className="flex-1">{register ? t('register.title') : ru ? 'По логину и паролю' : 'Username and password'}</span>
      <ChevronDown aria-hidden className="size-4 motion-safe:transition-transform" style={{ transform: expanded ? 'rotate(180deg)' : 'none' }} />
    </button>
    </>
  )
}
