import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Info, Shield, TriangleAlert } from 'lucide-react'
import { getActionPolicy, getPlans, getUpgradeOptions } from '@/lib/api-client'
import type { Plan } from '@/types/api'
import { usePurchaseStore } from '@/stores/purchase.store'
import {
  isSubscriptionLimitReached,
  notifySubscriptionLimitReached,
  subscriptionLimitMessage,
} from '@/lib/subscription-limit'
import { subscriptionQueryKeys } from '@/lib/subscription-query-keys'
import { useTrialToConvert } from '@/lib/trial-conversion'
import { BackButton } from '@/components/ui/back-button'
import { StadiumButton } from '@/components/ui/stadium-button'
import { TariffCard } from './tariff-card'
import { GUEST_PLAN_PARAM, readGuestPlanId } from './guest-plan-destination'

export default function PlansPage() {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const { selectPlan } = usePurchaseStore()

  const {
    data: plans = [],
    isLoading,
    isError,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ['plans'],
    queryFn: getPlans,
    staleTime: 300_000,
  })
  // A read that failed with nothing loaded is not an empty catalogue. The
  // service worker keeps no copy of this list (it is resolved per signed-in
  // subscriber), so offline this is what the page meets — and "no plans
  // available" would be a claim about the operator, not about the network.
  const loadFailed = isError && plans.length === 0

  const { data: actionPolicy, isFetched: policyFetched } = useQuery({
    queryKey: subscriptionQueryKeys.actionPolicy(),
    queryFn: () => getActionPolicy(),
    staleTime: 30_000,
  })

  // A subscriber holding a trial buys by converting it (`lib/trial-conversion`):
  // the purchase is an upgrade of the trial, so the list is what the trial can
  // become — the same plans as below unless the operator narrowed its upgrade
  // targets — and a slot is not needed. Same query as the upgrade page's.
  const { trial, settled: trialKnown } = useTrialToConvert()
  const {
    data: upgradeOptions,
    isLoading: targetsLoading,
    isError: targetsFailed,
    isFetching: targetsFetching,
    refetch: refetchTargets,
  } = useQuery({
    queryKey: ['upgrade-options', trial?.id ?? null],
    queryFn: () => getUpgradeOptions(trial!.id),
    enabled: trial !== null,
  })
  const trialTargets =
    upgradeOptions === undefined ? null : new Set(upgradeOptions.plans.map((option) => String(option.id)))

  // The public catalog endpoint already returns ONLY active, non-archived,
  // context-available plans. Free trials are CLAIMED (not bought) via the
  // dashboard TrialCta, so they must not appear in the paid "Buy" catalog;
  // paid trials (`trialFree === false`) stay purchasable.
  const activePlans = plans
    .filter((p) => !(p.isTrial && p.trialFree))
    .filter((p) => trial === null || trialTargets?.has(String(p.id)) === true)
  const limitReached = trial === null && isSubscriptionLimitReached(actionPolicy)
  const listLoading = isLoading || !trialKnown || (trial !== null && targetsLoading)
  const listFailed = loadFailed || (trial !== null && targetsFailed && upgradeOptions === undefined)

  function handleSelect(plan: Plan) {
    if (limitReached) {
      // Toast only — the banner above the list is already saying this, and the
      // user is not going anywhere. The native dialog stays reserved for the
      // purchase screen, which answers by navigating away.
      notifySubscriptionLimitReached(t, actionPolicy, { nativeAlert: false })
      return
    }
    selectPlan(plan)
    navigate('/purchase')
  }

  const limitNotice = subscriptionLimitMessage(t, actionPolicy)

  // `?plan=<id>`: a tariff a guest picked on `/tariffs` before signing up or
  // in (`guest-plan-destination.ts`). Once this subscriber's OWN list is known
  // — their prices, their trial, their capacity — the plan opens as if pressed
  // here, by the same `handleSelect`; a plan their list does not offer leaves
  // them on the list. Taken once, and dropped from the address. Read off the
  // document, as `?next=` is (`lib/next-destination.ts`): it arrives once,
  // with the navigation that opened this page.
  const [pickedPlanId] = useState(() =>
    typeof window === 'undefined'
      ? null
      : readGuestPlanId(new URLSearchParams(window.location.search).get(GUEST_PLAN_PARAM)),
  )
  const pickedTaken = useRef(false)
  useEffect(() => {
    if (pickedPlanId === null || pickedTaken.current) return
    if (listLoading || !policyFetched) return
    pickedTaken.current = true
    navigate('/plans', { replace: true })
    const picked = activePlans.find((plan) => String(plan.id) === pickedPlanId)
    if (picked !== undefined) handleSelect(picked)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickedPlanId, listLoading, policyFetched])

  return (
    <div className="pb-8">
      <div className="flex items-center gap-3 px-5 py-5">
        <BackButton fallback="/dashboard" label={t('common.back')} />
        <div>
          <h1 className="text-lg font-semibold">{t('plans.title')}</h1>
          <p className="text-xs text-[color:var(--brand-muted-foreground)]">{t('plans.subtitle')}</p>
        </div>
      </div>

      <div className="px-5 space-y-4">
        {/*
          At capacity the catalogue stays visible and this sits above it, rather
          than replacing it. Being full is a reason not to be able to BUY, not a
          reason to be unable to LOOK — and the answer to "so what should I
          switch to when a slot frees up" is exactly the list this used to hide.

          It is also the only announcement on this screen. There used to be a
          toast on mount saying the same sentence, plus a native Telegram dialog
          behind it; one static line the user can re-read beats three transient
          copies of it, and the toast survives where it belongs — on a tap the
          app has to refuse.
        */}
        {policyFetched && limitReached ? (
          <div
            role="status"
            className="flex items-start gap-3 rounded-2xl border border-amber-500/25 bg-amber-500/10 px-4 py-3"
          >
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400/90" />
            <p className="text-xs leading-relaxed text-amber-100/90">{limitNotice}</p>
          </div>
        ) : null}

        {/* Said before the choice, not after the payment: the plan picked here
            replaces the trial rather than joining it. */}
        {trial !== null ? (
          <div
            role="note"
            className="flex items-start gap-3 rounded-2xl border border-(--brand-ink)/25 bg-(--brand-ink)/10 px-4 py-3"
          >
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-(--brand-ink)" />
            <p className="text-xs leading-relaxed text-[color:var(--brand-foreground)]">
              {t('plans.trialConversion')}
            </p>
          </div>
        ) : null}

        {listLoading ? (
          Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="theme-skeleton h-[150px] animate-pulse rounded-card" />
          ))
        ) : listFailed ? (
          <div className="flex flex-col items-center gap-3 py-16 text-[color:var(--brand-muted-foreground)]">
            <Shield className="h-12 w-12 opacity-30" />
            <p>{t('plans.empty')}</p>
            <StadiumButton
              variant="secondary"
              loading={isFetching || targetsFetching}
              onClick={() => {
                if (loadFailed) void refetch()
                if (trial !== null && targetsFailed) void refetchTargets()
              }}
            >
              {t('common.retry')}
            </StadiumButton>
          </div>
        ) : activePlans.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-16 text-[color:var(--brand-muted-foreground)]">
            <Shield className="h-12 w-12 opacity-30" />
            <p>{t('plans.emptyAvailable')}</p>
          </div>
        ) : (
          activePlans.map((plan, i) => (
            <TariffCard key={plan.id} plan={plan} index={i} onClick={() => handleSelect(plan)} />
          ))
        )}
      </div>
    </div>
  )
}
