import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Star } from 'lucide-react'
import type { ActivityTab as Tab } from './inventory'
import { icons } from '../extensions/tab-query'
import { activityTile, TileText } from '../dashboard/components/quick-action-style'

export function PluginLink({ tab, labeled = false }: { tab: Tab; labeled?: boolean }) {
  const { t, i18n } = useTranslation()
  const label = tab.title[i18n.language.startsWith('ru') ? 'ru' : 'en']
  const Icon = icons[tab.icon] ?? Star
  return <Link to={(tab.game ? '/activity?game=' : '/extensions/') + encodeURIComponent(tab.id)} data-motion-action="" aria-label={label} title={label}
    className={labeled ? activityTile : 'grid size-9 place-items-center rounded-[var(--radius-pill)] border border-(--color-border-soft) bg-(--color-surface) text-(--brand-ink-text)'}>
    <Icon className="size-4" aria-hidden />
    {labeled && <TileText label={label} detail={tab.total ? tab.step + ' / ' + tab.total : t('activity.open')}
      progress={tab.total ? tab.step / tab.total : undefined} />}
  </Link>
}
