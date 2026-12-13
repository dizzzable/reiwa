import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { motion } from 'motion/react'
import { Bell, CreditCard, CheckCheck } from 'lucide-react'
import { getTransactions, getNotifications, markAllNotificationsRead, markNotificationRead } from '@/lib/api-client'
import { presentNotification } from '@/lib/notification-presenter'
import { supportTicketPath } from '@/lib/notification-target'
import { EmojiText } from '@/components/ui/emoji-text'
import { StadiumButton } from '@/components/ui/stadium-button'
import { formatDateTime } from '@/lib/utils'
import { cn } from '@/lib/utils'

const TX_STATUS: Record<string, { labelKey: string; color: string }> = {
  COMPLETED: { labelKey: 'activity.txStatus.COMPLETED', color: 'text-emerald-400' },
  PENDING:   { labelKey: 'activity.txStatus.PENDING',   color: 'text-amber-400' },
  FAILED:    { labelKey: 'activity.txStatus.FAILED',    color: 'text-red-400' },
  CANCELED:  { labelKey: 'activity.txStatus.CANCELED',  color: 'text-zinc-500' },
  REFUNDED:  { labelKey: 'activity.txStatus.REFUNDED',  color: 'text-blue-400' },
}

const CURRENCY_SYMBOLS: Record<string, string> = { USD: '$', RUB: '₽', USDT: '$' }

export default function ActivityPage() {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const [tab, setTab] = useState<'notifications' | 'transactions'>('notifications')
  const queryClient = useQueryClient()

  const { data: txData, isLoading: txLoading } = useQuery({
    queryKey: ['transactions'],
    queryFn: ({ signal }) => getTransactions(1, 20, { signal }),
    enabled: tab === 'transactions',
  })

  const { data: notifData, isLoading: notifLoading } = useQuery({
    queryKey: ['notifications'],
    queryFn: ({ signal }) => getNotifications(1, 20, { signal }),
    enabled: tab === 'notifications',
  })

  const markAllMutation = useMutation({
    mutationFn: markAllNotificationsRead,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] })
      queryClient.invalidateQueries({ queryKey: ['notifications', 'unread-count'] })
    },
  })

  const markOneMutation = useMutation({
    mutationFn: (id: string) => markNotificationRead(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] })
      queryClient.invalidateQueries({ queryKey: ['notifications', 'unread-count'] })
    },
  })

  const notifItems = (notifData?.notifications ?? []).map((n) => presentNotification(n, t))
  const unreadCount = notifItems.filter(n => !n.isRead).length

  return (
    <div className="pb-6">
      <div className="px-5 pt-6 pb-4">
        <h1 className="text-xl font-semibold">{t('activity.title')}</h1>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 px-5 mb-4">
        {(['notifications', 'transactions'] as const).map((tabKey) => (
          <button
            key={tabKey}
            onClick={() => setTab(tabKey)}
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

      {/* Notifications tab */}
      {tab === 'notifications' && (
        <div>
          {unreadCount > 0 && (
            <div className="flex justify-end px-5 mb-3">
              <StadiumButton
                size="sm" variant="ghost"
                onClick={() => markAllMutation.mutate()}
                loading={markAllMutation.isPending}
                icon={<CheckCheck className="h-4 w-4" />}
              >
                {t('activity.markAllRead')}
              </StadiumButton>
            </div>
          )}

          <div className="px-5 space-y-2">
            {notifLoading ? (
              Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="theme-skeleton h-16 animate-pulse rounded-2xl" />
              ))
            ) : !notifItems.length ? (
              <div className="theme-muted flex flex-col items-center gap-3 py-16">
                <Bell className="h-10 w-10 opacity-30" />
                <p className="text-sm">{t('activity.emptyNotifications')}</p>
              </div>
            ) : (
              notifItems.map((n, i) => (
                <motion.button
                  type="button"
                  key={n.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: i * 0.04 }}
                  onClick={() => {
                    const path = supportTicketPath(n.type, notifData?.notifications[i]?.payload)
                    if (path) navigate(path)
                    else if (!n.isRead) markOneMutation.mutate(n.id)
                  }}
                  className={cn(
                    'glass-card w-full p-4 text-left cursor-pointer transition-all',
                    !n.isRead && 'border-(--brand-ink)/20 bg-(--brand-ink)/3',
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        {!n.isRead && <span className="h-2 w-2 shrink-0 rounded-full bg-(--brand-ink)" />}
                        <p className="theme-title truncate text-sm font-medium">{n.title}</p>
                      </div>
                      <p className="theme-muted mt-1 line-clamp-2 text-xs">
                        <EmojiText text={n.body} />
                      </p>
                    </div>
                    <p className="theme-subtle shrink-0 text-xs">{formatDateTime(n.createdAt)}</p>
                  </div>
                </motion.button>
              ))
            )}
          </div>
        </div>
      )}

      {/* Transactions tab */}
      {tab === 'transactions' && (
        <div className="px-5 space-y-2">
          {txLoading ? (
            Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="theme-skeleton h-16 animate-pulse rounded-2xl" />
            ))
          ) : !txData?.transactions?.length ? (
            <div className="theme-muted flex flex-col items-center gap-3 py-16">
              <CreditCard className="h-10 w-10 opacity-30" />
              <p className="text-sm">{t('activity.emptyTransactions')}</p>
            </div>
          ) : (
            txData.transactions.map((tx: any, i: number) => {
              const status = TX_STATUS[tx.status] ?? { labelKey: '', color: 'text-zinc-400' }
              return (
                <motion.div
                  key={tx.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: i * 0.04 }}
                  className="glass-card p-4"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="theme-title text-sm font-medium">{tx.title ?? tx.plan?.name ?? tx.gatewayType}</p>
                      <p className="theme-subtle mt-0.5 text-xs">{formatDateTime(tx.createdAt)}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-semibold">
                        {CURRENCY_SYMBOLS[(tx.pricing as any)?.currency ?? tx.currency] ?? ''}{Number((tx.pricing as any)?.finalPrice ?? tx.amount ?? 0).toFixed(2)}
                      </p>
                      <p className={cn('text-xs', status.color)}>{status.labelKey ? t(status.labelKey) : tx.status}</p>
                    </div>
                  </div>
                </motion.div>
              )
            })
          )}
        </div>
      )}
    </div>
  )
}
