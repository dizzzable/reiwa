import { useTranslation } from 'react-i18next'
import { useSearchParams, Link } from 'react-router'
import { Bell, CreditCard, TicketPercent } from 'lucide-react'
import { cn } from '@/lib/utils'
import TransactionsPage from '../settings/transactions-page'
import NotificationsFeedPage from '../settings/notifications-feed-page'

import ActivityShortcuts from '../dashboard/components/activity-shortcuts'
import { activityTile } from '../dashboard/components/quick-action-style'
import { useIconDecor } from '@/lib/icon-decor'
import { useAccessMode } from '@/lib/use-access-mode'

function Shortcuts() {
  const { t } = useTranslation()
  const { known, restricted } = useAccessMode()
  const promo = useIconDecor('promo')
  if (!known || restricted) return null
  const Glyph = promo.Glyph ?? TicketPercent
  return (
    <div className="mb-5 grid grid-cols-2 gap-2 px-5 sm:grid-cols-4">
      <ActivityShortcuts action="quests" labeled />
      <ActivityShortcuts action="wheel" labeled />
      <ActivityShortcuts action="contests" labeled />
      <Link to="/promo" className={cn(activityTile, promo.effectClass)} style={promo.wrapperStyle} data-motion-action="">
        <Glyph className="size-4" style={promo.glyphStyle} aria-hidden />
        <span className="min-w-0 [overflow-wrap:anywhere]">{t('card.actions.promo')}</span>
      </Link>
    </div>
  )
}

export default function ActivityPage({ allowShortcuts = true }: { allowShortcuts?: boolean }) {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') === 'transactions' ? 'transactions' : 'notifications'
  return (
    <div className="pb-6">
      <div className="px-5 pt-6 pb-4">
        <h1 className="text-xl font-semibold">{t('activity.title')}</h1>
      </div>

      {allowShortcuts && <Shortcuts />}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 px-5 mb-4">
        {(['notifications', 'transactions'] as const).map((tabKey) => (
          <button
            key={tabKey}
            aria-pressed={tab === tabKey}
            onClick={() => setParams({ tab: tabKey }, { replace: true })}
            className={cn(
              'flex items-center gap-2 rounded-[var(--radius-pill)] px-3 py-2 text-sm font-medium transition-all',
              tab === tabKey
                ? 'bg-(--brand-primary) text-(--brand-primary-fg)'
                : 'bg-[var(--color-surface-high)] text-[var(--brand-muted-foreground)] hover:text-[var(--brand-foreground)]',
            )}
          >
            {tabKey === 'notifications' ? <Bell className="h-4 w-4" /> : <CreditCard className="h-4 w-4" />}
            {tabKey === 'notifications' ? t('activity.tabNotifications') : t('activity.tabTransactionsLabel')}
          </button>
        ))}
      </div>

      {tab === 'transactions' ? <TransactionsPage embedded /> : <NotificationsFeedPage embedded />}
    </div>
  )
}
