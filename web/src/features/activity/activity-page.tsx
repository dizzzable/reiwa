import { lazy, Suspense } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, Navigate, useSearchParams } from 'react-router'
import { ArrowLeft, TicketPercent } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useIconDecor } from '@/lib/icon-decor'
import ActivityShortcuts from '../dashboard/components/activity-shortcuts'
import { activityTile, TileText } from '../dashboard/components/quick-action-style'
import { hubIcons, hubTitle } from './hub'
import { PluginLink } from './activity-link'
import { useInventory } from './inventory'
import './activity.css'

const BusinessGames = lazy(() => import('../extensions/business-games'))

function Shortcuts() {
  const { t, i18n } = useTranslation()
  const { items, hub, pending, failed, retry } = useInventory()
  const [params] = useSearchParams()
  const game = items.find(item => typeof item !== 'string' && item.game && item.id === params.get('game'))
  const promo = useIconDecor('promo')
  const Glyph = promo.Glyph ?? TicketPercent
  const Badge = hubIcons[hub.icon]
  const title = hubTitle(hub, i18n.language, t('activity.title'))
  return <section className="rewards-section mx-auto w-full max-w-[42rem] px-5 pt-5 pb-8" aria-busy={pending}>
    <header className="mb-5 flex items-center gap-3">
      <Link to={game ? '/activity' : '/dashboard'} aria-label={game ? title : t('activity.home')} className="grid size-10 shrink-0 place-items-center rounded-[var(--radius-pill)] border border-(--color-border-soft) bg-(--color-surface)">
        <ArrowLeft className="size-5" aria-hidden />
      </Link>
      <h1 className="min-w-0 flex-1 text-xl font-semibold text-(--brand-foreground) [overflow-wrap:anywhere]">{title}</h1>
      <Badge className="size-5 shrink-0 text-(--brand-ink-text)" aria-hidden />
    </header>
    {game && typeof game !== 'string' ? <Suspense fallback={<p>{t('activity.loading')}</p>}>
      <BusinessGames selectedId={game.id} selectedRevision={game.catalogRevision} catalog={!!game.catalogRevision} placement="bonuses" />
    </Suspense> : <div className="rewards-grid" data-layout={hub.layout}>
      {items.map(item => typeof item !== 'string' ? <PluginLink key={item.id} tab={item} labeled /> :
        item === 'promo' ? <Link key={item} to="/promo" className={cn(activityTile, promo.effectClass)} style={promo.wrapperStyle} data-motion-action="">
          <Glyph className="size-4" style={promo.glyphStyle} aria-hidden />
          <TileText label={t('card.actions.promo')} detail={t('activity.promoInfo')} />
        </Link> : <ActivityShortcuts key={item} action={item} labeled />)}
    </div>}
    {!items.length && !failed && <p role="status" className="py-5 text-center text-sm text-(--brand-muted-foreground)">
      {t(pending ? 'activity.loading' : 'activity.empty')}
    </p>}
    {failed && <button type="button" className="mt-4 min-h-11 w-full rounded-[var(--radius-item)] bg-(--color-surface-high) px-4 text-sm" onClick={retry}>
      {t('activity.retry')}
    </button>}
  </section>
}

export default function ActivityPage({ allowShortcuts = true }: { allowShortcuts?: boolean }) {
  const [params] = useSearchParams()
  if (params.get('tab') === 'transactions') return <Navigate to="/settings/transactions" replace />
  if (params.get('tab') === 'notifications') return <Navigate to="/settings/notifications/feed" replace />
  return allowShortcuts ? <Shortcuts /> : <Navigate to="/dashboard" replace />
}
