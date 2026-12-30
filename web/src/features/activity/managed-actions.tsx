import type { CSSProperties, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import ActivityShortcuts from '../dashboard/components/activity-shortcuts'
import { groupActions, hubIcons, hubTitle } from './hub'
import { PluginLink } from './activity-link'
import { useInventory } from './inventory'

export default function ManagedActions({ compact, glow, promo }: {
  compact: boolean; glow?: CSSProperties; promo: ReactNode
}) {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const { hub, items, ready, pending } = useInventory()
  if (!items.length) return null
  if (groupActions(hub.mode, items.length, compact)) {
    const Icon = hubIcons[hub.icon]
    const title = hubTitle(hub, i18n.language, t('activity.title'))
    return <button type="button" aria-label={title} title={title} onClick={() => navigate('/activity')}
      style={items.includes('promo') ? glow : undefined}
      className="dashboard-activity-link relative inline-flex size-9 items-center justify-center rounded-[var(--radius-pill)] border border-(--color-border-soft) bg-(--color-surface) text-(--brand-ink-text) transition-colors hover:bg-(--color-surface-high)"
      data-motion-action="">
      <Icon aria-hidden className="size-4" />
      {ready && <span data-ready-reward="" aria-hidden className="absolute right-1 top-1 size-2 rounded-full bg-(--brand-ink)" />}
    </button>
  }
  if (pending && compact && hub.mode === 'auto') return null
  return items.map(item => typeof item !== 'string' ? <PluginLink key={item.id} tab={item} /> :
    item === 'promo' ? promo : <ActivityShortcuts key={item} action={item} includeHistory />)
}
