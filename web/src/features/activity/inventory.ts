import { useQuery, useQueryClient } from '@tanstack/react-query'
import { getContestIndicators, getWheel } from '@/lib/api-client'
import { getQuests } from '@/lib/api-client/quests'
import { isReadDenied } from '@/lib/read-failure'
import { useBranding } from '@/lib/branding-provider'
import { useAccessMode } from '@/lib/use-access-mode'
import { DEFAULT_HUB } from '@/types/branding'
import { useSession } from '@/hooks/use-session'
import { useCatalog70 } from '../extensions/catalog-query'
import { useTabQuery, type Tab } from '../extensions/tab-query'
import { availableQuests } from './available-quests'
import { DEFAULT_HEADER_ACTIONS, type Action } from './hub'

export type ActivityTab = Pick<Tab, 'id' | 'icon' | 'title' | 'total' | 'step'> & { game?: true; catalogRevision?: number }
export type Entry = Action | ActivityTab

/** Use the existing per-session queries. Never trust a configured tab id as an access grant. */
export function useInventory(visibilityOnly = false) {
  const client = useQueryClient()
  const { branding, emailEnabled } = useBranding()
  const { known, restricted, purchasesBlocked } = useAccessMode()
  const hub = branding.activityHub ?? DEFAULT_HUB
  const actions = branding.headerActions ?? DEFAULT_HEADER_ACTIONS
  const { session } = useSession()
  const allowed = known && !restricted && !!session && !session.isBlocked
  const read = allowed && !(visibilityOnly && actions.includes('promo'))
  const quests = useQuery({
    queryKey: ['quests'], queryFn: getQuests, enabled: read && actions.includes('quests'),
    staleTime: 30_000, retry: false,
  })
  const wheel = useQuery({
    queryKey: ['wheel'], queryFn: getWheel, enabled: read && actions.includes('wheel'),
    staleTime: 60_000, retry: false,
  })
  const contests = useQuery({
    queryKey: ['contests', 'icon'], queryFn: getContestIndicators, enabled: read && actions.includes('contests'),
    staleTime: 60_000, retry: false,
  })
  const { tabs, query } = useTabQuery(session?.id, read && !!session?.id && hub.plugins.some(item => !item.game), {
    queryKey: ['extensions', 'tabs', session?.id, 'menu'],
  })
  const catalog = useCatalog70(read && !purchasesBlocked && !!session?.id && hub.plugins.some(item => item.game))
  const games = useQuery({
    queryKey: ['extensions', 'business-games', session?.id],
    enabled: read && !purchasesBlocked && !!session?.id && hub.plugins.some(item => item.game),
    gcTime: 0, staleTime: 0, retry: false, refetchInterval: 30_000,
    queryFn: async ({ signal }) => {
      const { loadGameList } = await import('../extensions/game-list')
      if (!session?.id) return []
      return loadGameList(session.id, signal, client.getQueryData(['extensions', 'business-games', session.id]))
    },
  })
  const tasks = isReadDenied(quests.error) ? [] : availableQuests(quests.data?.quests ?? [], emailEnabled)
  const events = isReadDenied(contests.error) ? [] : contests.data ?? []
  const visible = {
    promo: true, quests: tasks.length > 0, wheel: !!wheel.data?.enabled && !isReadDenied(wheel.error),
    contests: events.some(c => c.status === 'ACTIVE' || c.status === 'DRAWN' || c.status === 'CANCELLED'),
  }
  const slots: (Entry | undefined)[] = [...actions]
  for (const { id, position, game } of hub.plugins) {
    const row = game && games.isEnabled && games.isFetchedAfterMount && !games.isError && !games.isPaused
      ? games.data?.find(candidate => candidate.id === id && (!candidate.runtime || candidate.runtime.placements.includes('bonuses'))) : undefined
    const app = game && catalog?.find(candidate => candidate.id === id && candidate.places.includes('bonuses'))
    slots.splice(position, 0, game ? app ? { game:true, catalogRevision:app.revision, id, title:app.title,
      icon:app.kind === 'game' ? 'game' : 'book', step:0, total:0 } : row && { game: true, id, title: row.title, icon: 'game', step: 0, total: 0 }
      : tabs?.find(tab => tab.id === id))
  }
  const items = allowed ? slots.filter((item): item is Entry =>
    !!item && (typeof item !== 'string' || visible[item])) : []
  const checks = [quests, wheel, contests, query, games].filter(q => q.isEnabled)
  const pending = !known || checks.some(q => q.isLoading)
  const failed = checks.filter(q => q.isError && !isReadDenied(q.error))
  const ready = items.some(item => (item === 'quests' && tasks.some(task => task.claimable)) ||
    (item === 'wheel' && wheel.data?.canSpin) ||
    (item === 'contests' && events.some(c => c.status === 'ACTIVE' && !c.entered && c.closed === null)))
  return { items, hub, pending, ready, failed: failed.length > 0,
    retry: () => { for (const q of failed) void q.refetch() } }
}
