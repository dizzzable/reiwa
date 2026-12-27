import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { Bell, CreditCard } from 'lucide-react'
import { cn } from '@/lib/utils'
import TransactionsPage from '../settings/transactions-page'
import NotificationsFeedPage from '../settings/notifications-feed-page'

export default function ActivityPage() {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') === 'transactions' ? 'transactions' : 'notifications'
  return (
    <div className="pb-6">
      <div className="px-5 pt-6 pb-4">
        <h1 className="text-xl font-semibold">{t('activity.title')}</h1>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 px-5 mb-4">
        {(['notifications', 'transactions'] as const).map((tabKey) => (
          <button
            key={tabKey}
            aria-pressed={tab === tabKey}
            onClick={() => setParams({ tab: tabKey }, { replace: true })}
            className={cn(
              'flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium transition-all',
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
