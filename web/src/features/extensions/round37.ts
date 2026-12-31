import { sample37, shot37, type Scene37, type Sample37, type StudioView37 } from '@/lib/api-client/studio37'
import type { Point } from './scene37'

export type Round = NonNullable<StudioView37['round']>
export type Input = { samples: Sample37[]; score: number; hits: number }
export const clamp = (n: number) => Math.round(Math.max(0, Math.min(1000, n)))

export function normalized(rect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>, x: number, y: number): Point | null {
  if (rect.height <= 0 || rect.width <= 0 || !Number.isFinite(x) || !Number.isFinite(y)) return null
  return { x: clamp((x - rect.left) * 1000 / rect.width), y: clamp((y - rect.top) * 1000 / rect.height) }
}

export function appendShot(scene: Scene37, seed: number, input: Input, sample: Sample37) {
  const previous = input.samples.at(-1)?.[5]
  if (input.samples.length >= scene.shots || (previous !== undefined && (sample[4] < previous ||
    sample[5] - previous < scene.intervalMs))) return null
  const shot = shot37(scene, sample, seed)
  if (!shot) return null
  return {
    shot,
    next: { samples: [...input.samples, sample], score: Math.max(0, input.score + shot.delta),
      hits: input.hits + Number(shot.delta > 0) },
  }
}

// Only restore from a fresh server-confirmed round. Neither the timer nor the
// outcome, subscription, user identity or claim token is kept in this tab.
export function draftKey(gameId: string, revision: number, round: Round) {
  return ['reiwa', 'studio37', gameId, revision, round.sceneId, round.id, round.seed, round.start].join(':')
}

export function saveDraft(key: string, samples: Sample37[]) {
  try {
    const prefix = 'reiwa:studio37:'
    const entries = Object.keys(sessionStorage).filter(k => k.startsWith(prefix) && k !== key)
    // Keep at most eight small drafts instead of growing with every new round.
    for (const orphan of entries.slice(0, -7)) sessionStorage.removeItem(orphan)
    sessionStorage.setItem(key, JSON.stringify(samples))
  } catch { /* Storage is optional in private windows and Mini Apps. */ }
}

export function discardDraft(key: string) {
  try { sessionStorage.removeItem(key) } catch { /* Storage is optional. */ }
}

export function readDraft(scene: Scene37, round: Round, key: string): Input {
  const empty = { samples: [], hits: 0, score: 0 }
  if (round.serverNow >= round.deadline) return empty
  try {
    const encoded = sessionStorage.getItem(key)
    if (!encoded || encoded.length > 12_000) return empty
    const saved: unknown = JSON.parse(encoded)
    if (!Array.isArray(saved) || saved.length > scene.shots) return empty
    let restored: Input = empty
    for (const value of saved) {
      const row = sample37.safeParse(value)
      if (!row.success || row.data[5] > round.serverNow - round.start) return empty
      const result = appendShot(scene, round.seed, restored, row.data)
      if (!result) return empty
      restored = result.next
    }
    return restored
  } catch { return empty }
}

/** Drop drafts no longer present in a successful account-scoped response.
 * A transient transport failure has no authority to discard an open round. */
export function reconcileDrafts(games: readonly { id: string; revision: number; studio?: StudioView37 }[]) {
  const valid = new Set(games.flatMap(game => game.studio?.round
    ? [draftKey(game.id, game.revision, game.studio.round)] : []))
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith('reiwa:studio37:') && !valid.has(key)) sessionStorage.removeItem(key)
    }
  } catch { /* Storage is optional. */ }
}
