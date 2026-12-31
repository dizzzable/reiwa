import { describe, expect, it } from 'vitest'
import { input35, readGame35 } from '../../src/api/lib/game35.js'

const id = '701f4141-eeff-460b-8ad5-3103d098b218'
const cmd = { id, revision: 1, sequence: 3, subscriptionId: null, requestId: id, accountId: 'player' }
const label = { ru: 'Звёзды', en: 'Stars' }
const scene = { id: 'stars', title: label, shots: 2, seconds: 10, intervalMs: 200, goal: 3, holdMs: 500,
  gesture: 'tap', gravity: 0, bounce: 0, wind: 0, objects: [
    { id: 'orb', kind: 'target', shape: 'circle', motion: 'none', points: 2, tone: 'accent', x: 500, y: 500,
      w: 200, h: 200, vx: 0, vy: 0, fromMs: 0, toMs: 10000 },
  ] }
const round = { sceneId: 'stars', id, seed: 1, start: 1000, serverNow: 3000, deadline: 11000 }
const studio = { config: { scenes: [scene], sprites: [] }, rank: null, lastScore: 0, standings: [], round }
const game = { id, revision: 1, sequence: 1, title: label, message: label, moves: [{ label, cost: 0 }, { label, cost: 0 }],
  events: [], readUser: false, readSubscription: false, joined: true, requiresSubscription: false,
  subscriptionId: null, subscriptions: [], state: [0, 0, 0], labels: [label, label, label],
  remaining: 0, points: null, leaders: [], last: null, studio }

describe('Game Studio commands in the cabinet BFF', () => {
  it('accepts scene selection and typed normalized coordinates, never browser claims or mixed traces', () => {
    const start = { ...cmd, action: 'start', sceneId: 'stars' }
    expect(input35.parse(start)).toEqual(start)
    expect(input35.safeParse({ ...start, sceneId: '../other' }).success).toBe(false)
    const row = [10, 300, 11, 300, 40, 350]
    const submit = { ...cmd, action: 'finish', roundId: id, samples: [row, [0, 0, 2, 0, 380, 500]] }
    expect(input35.parse(submit)).toEqual(submit)
    for (const patch of [{ accountId: '' }, { rank: 1 }, { points: 777 }, { seed: 1 }, { elapsed: 3 },
      { samples: [row, [0, 0, 0]] }, { samples: [[1001, 200, 320, 90, 490, 540]] }, { samples: [row, row] },
      { samples: [[100, 100, 100, 200, 10, 9]] }, { samples: [row, [1, 1, 1, 1, 260, 800]] },
      { samples: [row, [1, 1, 1, 1, 355, 410]] },
      { samples: Array.from({ length: 201 }, (_, i) => [0, 0, 0, 0, i * 120, i * 120]) }]) {
      expect(input35.safeParse({ ...submit, ...patch }).success).toBe(false)
    }
    expect(input35.safeParse({ ...submit, samples: [[1, 2, 3]] }).success).toBe(true)
  })

  it('drops a mismatched round or account, unknown sprite reference and playable paid studio', async () => {
    const read = (patch: Record<string, unknown>) => readGame35(Promise.resolve({ games: [{ ...game, ...patch }], reason: null }))
    expect((await read({ private: 'never-forward' }))?.games[0]).toEqual(game)
    for (const patch of [{ joined: false }, { moves: [{ label, cost: 2 }, { label, cost: 0 }] },
      { studio: { ...studio, round: { ...round, sceneId: 'other' } } },
      { studio: { ...studio, round: { ...round, deadline: round.deadline + 1 } } },
      { studio: { ...studio, config: { ...studio.config, html: '<p>Unexpected</p>' } } },
      { studio: { ...studio, config: { ...studio.config, scenes: [{ ...scene, objects: [{ ...scene.objects[0], sprite: 'other' }] }] } } },
      { board: { columns: 1, actions: [{ glyph: 'orb', blocked: [] }, { glyph: 'gift', blocked: [] }] } }]) {
      expect(await read(patch)).toBeNull()
    }
  })
})
