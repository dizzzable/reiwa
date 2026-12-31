import { lazy, Suspense, useCallback, useEffect, useState, useSyncExternalStore, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { CatalogPages } from './catalog70'
import { useCatalog70 } from './catalog-query'
import { HomeActionLayout } from './home-actions'
import { useSession } from '@/hooks/use-session'
import { useAccessMode } from '@/lib/use-access-mode'
import { getPlacementNotices, runtimeSlots, type PlacementNotice } from '@/lib/api-client/profile'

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

const Games = lazy(() => import('./business-games').catch(() => ({ default: () => <></> })))

function Launch({ notice, replaceKey, replacing, setReplacement }: {
  notice: PlacementNotice; replaceKey?: string; replacing: boolean; setReplacement: Dispatch<SetStateAction<string | undefined>>
}) {
  const { session } = useSession()
  const { known, restricted, purchasesBlocked } = useAccessMode()
  const { i18n } = useTranslation()
  const [openedBy, setOpenedBy] = useState<string>()
  const [ready, setReady] = useState(false)
  const onReadyChange = useCallback((active: boolean) => {
    setReady(active)
    if (!active && replaceKey) setReplacement(value => value === replaceKey ? undefined : value)
  }, [replaceKey, setReplacement])
  if (!session?.id || !known || session.isBlocked || restricted || purchasesBlocked || !notice.runtime) return null
  const lang = i18n.language.startsWith('ru') ? 'ru' : 'en'
  const open = openedBy === session.id
  const heading = lang === 'ru' ? (open ? 'Свернуть' : 'Открыть') : (open ? 'Collapse' : 'Open')
  return <section className="mb-4 overflow-hidden rounded-[var(--radius-card)] border border-(--color-border-soft) bg-(--color-surface-high)">
    <button className="flex min-h-12 w-full items-center justify-between gap-3 px-4 py-3 text-start focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--brand-primary)"
      type="button" aria-expanded={open} onClick={() => setOpenedBy(open ? undefined : session.id)}>
      <bdi className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]">{notice.title[lang]}</bdi>
      <span className="shrink-0 rounded-[var(--radius-pill)] bg-(--brand-primary) px-4 py-2 text-sm font-medium text-(--brand-primary-fg)">{heading}</span>
    </button>
    {open && <div className="px-2"><Suspense fallback={<p role="status">{lang === 'ru' ? 'Загрузка…' : 'Loading…'}</p>}>
      {ready && replaceKey && <button type="button" className="mb-3 min-h-11 w-full rounded-[var(--radius-pill)] border border-(--color-border-soft) px-4 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-(--brand-primary)"
        aria-pressed={replacing} onClick={() => setReplacement(replacing ? undefined : replaceKey)}>
        {replacing ? (lang === 'ru' ? 'Вернуть стандартный вид' : 'Restore standard view')
          : (lang === 'ru' ? 'Показать вместо раздела' : 'Replace section content')}
      </button>}
      <Games selectedId={notice.id} selectedRevision={notice.revision} catalog={notice.catalog} placement={notice.runtime}
        replacement={replaceKey && notice.revision ? {revision:notice.revision,onReadyChange} : undefined} />
    </Suspense></div>}
  </section>
}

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
          ((group === 'extensions' && (area === 'placements' || area === 'tabs' || area === 'catalog' || area === 'catalog-app')) ||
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
  const legacy = live && slot && query.isFetchedAfterMount && !query.isError && !query.isPaused ? query.data : undefined
  // A slow or unavailable legacy plugin reader cannot suppress SDK 7.
  const catalog = useCatalog70(live && !!slot && Object.values(runtimeSlots).some(value => value === slot))
  const cards = legacy || catalog ? [...(legacy ?? [])] : undefined
  for (const app of catalog ?? []) {
    const section = app.sections.find(s => slot === runtimeSlots[s.place])
    if (section) cards?.push({
      id:app.id, revision:app.revision, catalog:true, component:'notice', runtime:section.place, title:app.title,
      message:app.title, tone:'info', ...(section.replace && {replace:true as const}),
      placement:{position:section.position,order:section.order},
    })
  }
  // Only a matching live, opted-in worker can offer a temporary switch.
  // Leave native content mounted, preserving forms and navigation on exit.
  const [replacement, setReplacement] = useState<string>()
  const candidates = cards?.filter(card => card.runtime && card.replace && card.revision)
  const candidate = candidates?.length === 1 ? candidates[0] : undefined
  const replaceKey = candidate ? slot + ':' + candidate.id + ':' + candidate.revision : undefined
  const replacing = !!replaceKey && replacement === replaceKey
  function section(position: 'before' | 'after') {
    const rows = cards?.filter(card => !card.app?.replaceActions && (card.placement?.position ?? 'before') === position)
      .sort((a,b) => (a.placement?.order ?? 50) - (b.placement?.order ?? 50))
    return rows?.length ? (
      <Suspense fallback={null}>
        <div className="mx-auto w-full max-w-[46rem] px-4 pt-4">
          <CatalogPages key={slot + ':' + position} items={rows} render={card => card.runtime ? <Launch key={slot + ':' + card.id + ':' + card.revision} notice={card}
            replaceKey={card === candidate ? replaceKey : undefined} replacing={replacing} setReplacement={setReplacement} /> : card.app ? <StudioView key={card.id + ':' + card.revision} side="cabinet"
            scope={{ id: card.id, revision: card.revision, slot }} app={card.app} locale={i18n.language.startsWith('ru') ? 'ru' : 'en'} /> :
            <NoticeList key={card.id} notices={[card]} locale={i18n.language.startsWith('ru') ? 'ru' : 'en'} inline />} />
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
  return <HomeActionLayout.Provider value={layout}>{slot === 'cabinet.dashboard' && cards && <Suspense fallback={null}><ExtensionTabs /></Suspense>}{section('before')}
    <div hidden={replacing} style={{display:replacing ? 'none' : 'contents'}}>{children}</div>
    {section('after')}</HomeActionLayout.Provider>
}
