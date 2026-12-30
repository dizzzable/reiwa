import { useQuery } from '@tanstack/react-query'
import { apiClient } from '@/lib/api-client/transport'
import { BarChart3, BookOpen, CircleHelp, Gamepad2, Gift, Star } from 'lucide-react'
import type { ProfileNotice } from '@/lib/api-client/profile'

import type { StudioApp, StudioState, Facts } from './studio'
export const icons = { chart: BarChart3, book: BookOpen, help: CircleHelp, game: Gamepad2, gift: Gift, star: Star }
type Text = ProfileNotice['title']
export type Tab = ProfileNotice & {
  app?: StudioApp; state?: StudioState; facts?: Facts
  revision: number; icon: keyof typeof icons; destination?: 'quests' | 'plans' | 'exchange'
  total: number; step: number; scored?: number; score?: number
  prompt?: { label: Text; choices: Text[] }
}
export type TabResponse = { accountId: string; cards: Tab[] }

export function useTabQuery(accountId: string | undefined, enabled: boolean, options: { queryKey: readonly unknown[] }) {
  const query = useQuery({
    ...options,
    enabled, retry: false, gcTime: 0, staleTime: 0, refetchInterval: 30000,
    queryFn: async ({ signal }) => {
      const { data } = await apiClient.get<TabResponse | null>('/me/extension-tabs', { signal, timeout: 4500 })
      return data && data.accountId === accountId && Array.isArray(data.cards) ? data.cards : []
    },
  })
  const tabs = enabled && query.isFetchedAfterMount && !query.isError && !query.isPaused ? query.data : undefined
  return { query, tabs }
}
