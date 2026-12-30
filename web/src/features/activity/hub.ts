import { Gamepad2, Gift, Sparkles, Star, TicketPercent, Trophy } from 'lucide-react'
import type { ActivityHub, Branding } from '@/types/branding'

export const hubIcons = { gift: Gift, sparkles: Sparkles, game: Gamepad2, trophy: Trophy, star: Star, ticket: TicketPercent }
export type Action = NonNullable<Branding['headerActions']>[number]
export const DEFAULT_HEADER_ACTIONS = ['promo', 'quests', 'wheel', 'contests'] as const

export function hubTitle(hub: ActivityHub | undefined, language: string | undefined, fallback: string) {
  return (language?.startsWith('ru') ? hub?.titleRu : hub?.titleEn)?.trim() || fallback
}

export function groupActions(mode: ActivityHub['mode'], count: number, compact: boolean) {
  return count > 0 && (mode === 'grouped' || (mode === 'auto' && compact && count > 1))
}
