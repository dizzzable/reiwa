import { useId } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { motion } from 'motion/react'
import { ShoppingCart, RotateCcw, Copy, ExternalLink, Wifi, WifiOff } from 'lucide-react'
import { getSubscription, getActionPolicy } from '@/lib/api-client'
import { StadiumButton } from '@/components/ui/stadium-button'
import { BackButton } from '@/components/ui/back-button'
import { SubscriptionStatusBadge } from '@/components/ui/subscription-status-badge'
import { TipCard } from '@/components/ui/tip-card'
import { SubscriptionPartRows } from '@/components/subscription/subscription-part-rows'
import { readSubscriptionParts } from '@/lib/subscription-parts'
import {
  isSubscriptionLimitReached,
  subscriptionLimitMessage,
} from '@/lib/subscription-limit'
import { useOperatorTimeZone } from '@/lib/operator-time-zone'
import { calendarDaysUntil, phoneZone } from '@/lib/operator-zone'
import { formatDate } from '@/lib/utils'
import { toast } from 'sonner'
import { subscriptionQueryKeys } from '@/lib/subscription-query-keys'
import {
  canRenewSubscription,
  renewalReasonKey,
} from '@/features/dashboard/components/subscription-action-policy'
import { isUpgradeClosedForLifetime } from '@/features/renewal/lifetime-renewal'
import { useTrialToConvert } from '@/lib/trial-conversion'

export default function SubscriptionPage() {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const renewalReasonId = useId()

  const { data: sub, isLoading } = useQuery({
    queryKey: subscriptionQueryKeys.detail,
    queryFn: getSubscription,
    retry: false,
  })

  const { data: policy } = useQuery({
    queryKey: subscriptionQueryKeys.actionPolicy(sub?.id ?? null),
    queryFn: () => getActionPolicy(sub?.id),
    enabled: !isLoading,
    // Always load capacity — needed even when there is no "current" sub row
    // (empty account / multi-sub portfolio edge cases).
    staleTime: 30_000,
  })

  // The panel sends the date as `expiresAt`; `expireAt` is the legacy name an
  // older answer used. Reading only the legacy one left «Истекает» at «—» and
  // never counted the days or warned of the end.
  const expiresAt = sub?.expiresAt ?? sub?.expireAt ?? null
  // The date and its days on ONE calendar — the operator's once the panel has
  // named it, the phone's until then: «сегодня» the day it ends there, never a
  // day more than the date beside it says (it was elapsed time rounded up).
  const dateZone = useOperatorTimeZone()
  // A subscription of two parts counts traffic per part: «Трафик» becomes a
  // row for each, as on its card. `null` for every other subscription.
  const parts = readSubscriptionParts(sub)
  const expiresOn = expiresAt === null ? null : new Date(expiresAt)
  const daysLeft =
    expiresOn === null || Number.isNaN(expiresOn.getTime())
      ? null
      : calendarDaysUntil(expiresOn, new Date(), dateZone ?? phoneZone())
  const isExpiringSoon = daysLeft !== null && daysLeft <= 3 && (sub?.status === 'ACTIVE' || sub?.status === 'LIMITED')
  const canRenew = canRenewSubscription(sub ?? null, false, policy?.canRenew)
  // Why «Продлить подписку» is not offered: a trial is upgraded, and a
  // subscription with no end date has nothing to renew.
  const reasonKey = renewalReasonKey(sub ?? null, policy?.lifetime)
  const renewalReason = reasonKey === null ? null : t(reasonKey)
  // Nor is its plan changed by a purchase: «Сменить тариф» is closed, and says why.
  const upgradeClosed = isUpgradeClosedForLifetime(sub ?? null, policy?.lifetime)
  const canUpgrade = policy?.canUpgrade === true && !upgradeClosed
  const upgradeReasonId = useId()
  // Beside a trial a purchase converts it (`lib/trial-conversion`): the panel
  // then closes «buy another» (`canBuy`), yet buying is exactly what converts
  // it, and it takes no free slot.
  const { trial } = useTrialToConvert()

  function copyUrl() {
    if (!sub?.url) return
    navigator.clipboard.writeText(sub.url).then(() => toast.success(t('subscription.linkCopied')))
  }

  if (isLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-(--brand-ink) border-t-transparent" />
      </div>
    )
  }

  return (
    <div className="pb-8">
      {/* Header */}
      <div className="flex items-center gap-3 px-5 py-5">
        <BackButton fallback="/dashboard" label={t('common.back')} />
        <h1 className="text-lg font-semibold">{t('subscription.pageTitle')}</h1>
      </div>

      {!sub ? (
        <div className="px-5 space-y-4">
          <TipCard tone="info" icon={<WifiOff className="h-4 w-4" />}>
            {t('subscription.noSubTip')}
          </TipCard>
          <StadiumButton
            fullWidth size="lg"
            // At capacity it still opens the catalogue to look at; the plans
            // page says why a plan cannot be bought.
            onClick={() => navigate('/plans')}
            icon={<ShoppingCart className="h-5 w-5" />}
            glow={!isSubscriptionLimitReached(policy)}
          >
            {t('subscription.choosePlan')}
          </StadiumButton>
        </div>
      ) : (
        <div className="px-5 space-y-4">
          {/* Main card */}
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className="glass-card p-5 space-y-4"
          >
            <div className="flex items-start justify-between">
              <div>
                <p className="text-lg font-semibold">{sub.plan?.name ?? t('subscription.planFallback')}</p>
                {sub.isTrial && <span className="text-xs text-violet-400">{t('subscription.trialPeriod')}</span>}
              </div>
              <SubscriptionStatusBadge status={sub.status} />
            </div>

            {/* Stats grid. Dense, so the tiles after a full-width «Трафик»
                (two parts) move up into the cell it left beside «Истекает». */}
            <div className="grid grid-flow-dense grid-cols-2 gap-3">
              <div className="rounded-xl bg-[color:var(--color-surface-high)] p-3">
                <p className="text-xs text-muted-foreground uppercase tracking-wide">{t('subscription.expires')}</p>
                <p className="mt-1 font-semibold text-foreground">{formatDate(expiresAt, dateZone)}</p>
                {daysLeft !== null && (
                  <p className={`text-xs mt-0.5 ${daysLeft <= 3 ? 'text-(--brand-ink-text)' : 'text-muted-foreground'}`}>
                    {daysLeft === 0 ? t('subscription.today') : t('subscription.daysLeftShort', { count: daysLeft })}
                  </p>
                )}
              </div>
              {parts !== null ? (
                <div className="col-span-2 rounded-xl bg-[color:var(--color-surface-high)] p-3">
                  <p className="text-xs text-muted-foreground uppercase tracking-wide">{t('subscription.traffic')}</p>
                  <SubscriptionPartRows parts={parts} surface="theme" className="mt-2" />
                </div>
              ) : (
                <div className="rounded-xl bg-[color:var(--color-surface-high)] p-3">
                  <p className="text-xs text-muted-foreground uppercase tracking-wide">{t('subscription.traffic')}</p>
                  <p className="mt-1 font-semibold text-foreground">
                    {sub.trafficLimit ? `${sub.trafficLimit} ${t('common.gb')}` : t('subscription.unlimited')}
                  </p>
                </div>
              )}
              {sub.deviceLimit && (
                <div className="rounded-xl bg-[color:var(--color-surface-high)] p-3">
                  <p className="text-xs text-muted-foreground uppercase tracking-wide">{t('subscription.devicesLabel')}</p>
                  <p className="mt-1 font-semibold text-foreground">{sub.deviceLimit}</p>
                </div>
              )}
              <div className="rounded-xl bg-[color:var(--color-surface-high)] p-3">
                <p className="text-xs text-muted-foreground uppercase tracking-wide">{t('subscription.typeLabel')}</p>
                <p className="mt-1 font-semibold text-foreground">{sub.plan?.type ?? '—'}</p>
              </div>
            </div>

            {/* Subscription URL */}
            {sub.url && (
              <div className="flex items-center gap-2 rounded-xl border border-[color:var(--color-border-soft)] bg-[color:var(--color-surface-high)] p-3">
                <Wifi className="h-4 w-4 shrink-0 text-emerald-400" />
                <p className="flex-1 truncate text-xs font-mono text-muted-foreground">{sub.url}</p>
                <button onClick={copyUrl} className="shrink-0 text-muted-foreground transition-colors hover:text-foreground">
                  <Copy className="h-4 w-4" />
                </button>
                {/* The merged link of a two-part subscription has no page to
                    open: a browser asking it is sent back to this cabinet. */}
                {sub.mergedLinkToken ? null : (
                  <a href={sub.url} target="_blank" rel="noopener noreferrer" className="shrink-0 text-muted-foreground transition-colors hover:text-foreground">
                    <ExternalLink className="h-4 w-4" />
                  </a>
                )}
              </div>
            )}
          </motion.div>

          {/* Expiry warning */}
          {isExpiringSoon && (
            <TipCard tone="warning">
              {t('subscription.expiresInWarning', { count: daysLeft })}
            </TipCard>
          )}

          {/* Action buttons */}
          <div className="space-y-3">
            {(canRenew || renewalReason) && (
              <StadiumButton
                fullWidth size="lg"
                disabled={!canRenew}
                aria-describedby={renewalReason ? renewalReasonId : undefined}
                onClick={() => {
                  if (canRenew) navigate('/renew')
                }}
                icon={<RotateCcw className="h-5 w-5" />}
                glow={canRenew && isExpiringSoon}
              >
                {t('subscription.renewFull')}
              </StadiumButton>
            )}
            {renewalReason && (
              <p
                id={renewalReasonId}
                role="note"
                className="text-sm leading-relaxed text-muted-foreground"
              >
                {renewalReason}
              </p>
            )}
            {(policy?.canBuy === true || trial !== null) && policy?.canRenew !== true && (
              <StadiumButton
                fullWidth size="lg"
                onClick={() => navigate('/plans')}
                icon={<ShoppingCart className="h-5 w-5" />}
                glow
              >
                {t(trial !== null ? 'subscription.buyForTrial' : 'subscription.buyNew')}
              </StadiumButton>
            )}
            {/* Capacity full: no Buy CTA, an explanation and a way to LOOK at
                the plans — the plans page refuses the tap on one. Server also
                rejects NEW/ADDITIONAL checkout with SUBSCRIPTION_LIMIT_REACHED. */}
            {trial === null && isSubscriptionLimitReached(policy) && (
              <>
                <TipCard tone="warning">{subscriptionLimitMessage(t, policy)}</TipCard>
                <StadiumButton fullWidth variant="outline" onClick={() => navigate('/plans')}>
                  {t('subscription.viewPlans')}
                </StadiumButton>
              </>
            )}
            {(canUpgrade || upgradeClosed) && (
              <StadiumButton
                fullWidth
                disabled={!canUpgrade}
                aria-describedby={upgradeClosed ? upgradeReasonId : undefined}
                onClick={() => {
                  if (canUpgrade) navigate('/upgrade')
                }}
                variant="outline"
              >
                {t('subscription.upgradePlan')}
              </StadiumButton>
            )}
            {upgradeClosed && (
              <p
                id={upgradeReasonId}
                role="note"
                className="text-sm leading-relaxed text-muted-foreground"
              >
                {t('upgrade.lifetime')}
              </p>
            )}
            <StadiumButton
              fullWidth
              onClick={() => navigate('/subscription/devices')}
              variant="secondary"
            >
              📱 {t('subscription.manageDevices')}
            </StadiumButton>
          </div>
        </div>
      )}
    </div>
  )
}
