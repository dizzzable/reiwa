import { lazy, Suspense, useEffect, useSyncExternalStore, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { HomeActionLayout } from './home-actions'
import { getPlacementNotices } from '@/lib/api-client/profile'

const routes = {
  '/dashboard': 'cabinet.dashboard',
  '/subscription': 'cabinet.subscription',
  '/subscription/devices': 'cabinet.subscription.devices',
  '/subscription/connect': 'cabinet.subscription.connect',
  '/partner': 'cabinet.partner',
  '/plans': 'cabinet.plans',
  '/purchase': 'cabinet.purchase',
  '/renew': 'cabinet.renew',
  '/upgrade': 'cabinet.upgrade',
  '/addons': 'cabinet.addons',
  '/activity': 'cabinet.activity',
  '/promo': 'cabinet.promo',
  '/referrals': 'cabinet.referrals',
  '/referrals/exchange': 'cabinet.referrals.exchange',
  '/wheel': 'cabinet.wheel',
  '/events': 'cabinet.events',
  '/settings/transactions': 'cabinet.settings.transactions',
  '/settings/faq': 'cabinet.settings.faq',
  '/settings/notifications': 'cabinet.settings.notifications',
  '/support': 'cabinet.support'
} as const

const StudioView = lazy(() => import('./studio-view').catch(() => ({ default: () => <></> })))
const ExtensionTabs = lazy(() => import('./tabs').catch(() => ({ default: () => <></> })))
const NoticeList = lazy(() => import('../settings/profile-notices')
  .then(module => ({ default: module.NoticeList }))
  .catch(() => ({ default: () => <></> })))

function subscribe(change: () => void) {
  document.addEventListener('visibilitychange', change)
  window.addEventListener('offline', change)
  window.addEventListener('online', change)
  return () => {
    document.removeEventListener('visibilitychange', change)
    window.removeEventListener('offline', change)
    window.removeEventListener('online', change)
  }
}

const visible = () => navigator.onLine && !document.hidden

export function Placements({ path, children }: { path: string; children: ReactNode }) {
  const slot = routes[path.replace(/\/$/, '') as keyof typeof routes]
  const { i18n } = useTranslation()
  const live = useSyncExternalStore(subscribe, visible, () => false)
  // React Query watches visibility changes. Switching windows and restoring
  // from the back-forward cache need not fire one. Refresh only mounted
  // extension surfaces, without cancelling another read or touching forms.
  const client = useQueryClient()
  useEffect(() => {
    function refresh() {
      if (!visible()) return
      void client.refetchQueries({
        type: 'active',
        predicate: ({ queryKey: [group, area], state }) =>
          ((group === 'extensions' && (area === 'placements' || area === 'tabs')) ||
            (group === 'profile' && area === 'extension-cards')) &&
          Date.now() - Math.max(state.dataUpdatedAt, state.errorUpdatedAt) >= 5_000,
      }, { cancelRefetch: false })
    }
    window.addEventListener('focus', refresh)
    window.addEventListener('pageshow', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      window.removeEventListener('pageshow', refresh)
    }
  }, [client])
  const query = useQuery({
    queryKey: ['extensions', 'placements', slot],
    queryFn: ({ signal }) => getPlacementNotices(slot, signal),
    enabled: !!slot && live,
    staleTime: 0, gcTime: 0, refetchOnWindowFocus: true, retry: false, refetchInterval: 30_000,
  })
  const cards = live && slot && query.isFetchedAfterMount && !query.isError && !query.isPaused ? query.data : undefined
  function section(position: 'before' | 'after') {
    const rows = cards?.filter(card => !card.app?.replaceActions && (card.placement?.position ?? 'before') === position)
    return rows?.length ? (
      <Suspense fallback={null}>
        <div className="mx-auto w-full max-w-[46rem] px-4 pt-4">
          {rows.map(card => card.app ? <StudioView key={card.id + ':' + card.revision} side="cabinet"
            scope={{ id: card.id, revision: card.revision, slot }} app={card.app} locale={i18n.language.startsWith('ru') ? 'ru' : 'en'} /> :
            <NoticeList key={card.id} notices={[card]} locale={i18n.language.startsWith('ru') ? 'ru' : 'en'} inline />)}
        </div>
      </Suspense>
    ) : null
  }
  const actions = slot === 'cabinet.dashboard' ? cards?.find(card => card.home?.cabinet)?.home?.cabinet : undefined
  const custom = slot === 'cabinet.dashboard' ? cards?.find(card => card.app?.replaceActions) : undefined
  const layout = custom?.app ? {
    order: ['connect','renew','upgrade','topUp'] as ('connect' | 'renew' | 'upgrade' | 'topUp')[],
    columns: 2 as const, studio: { app: custom.app, id: custom.id, revision: custom.revision, key: custom.id + ':' + custom.revision },
  } : actions
  return <HomeActionLayout.Provider value={layout}>{slot === 'cabinet.dashboard' && cards && <Suspense fallback={null}><ExtensionTabs /></Suspense>}{section('before')}{children}{section('after')}</HomeActionLayout.Provider>
}
