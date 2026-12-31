import { describe, expect, it } from 'vitest'
import { input35, readGame35 } from '../../src/api/lib/game35.js'
import { placementReader } from '../../src/api/lib/profile-notices.js'

const id = '701f4141-eeff-460b-8ad5-3103d098b218'
const label = { ru: 'Импульс', en: 'Pulse' }
const runtime = {
  js: 'sdk.on("state", () => {})', html: '<div>Pulse</div>', css: '', width: 720, height: 300, surface: '2d',
  placements: ['profile', 'home'], audio: false, inputs: [{ min: 0, max: 100 }], inventory: 1, rooms: 2,
  room: { id: 2, version: 3, values: Array(8).fill(0) }, inventoryValues: [0], serverNow: 3000, lastMoveAt: null,
}
const game = { id, revision: 1, sequence: 1, title: label, message: label, moves: [{ label, cost: 0 }],
  events: [], readUser: false, readSubscription: false, joined: true, requiresSubscription: false,
  subscriptionId: null, subscriptions: [], state: [0, 0, 0], labels: [label, label, label],
  remaining: 5, points: null, leaders: [], last: null, runtime }
const read = (patch: Record<string, unknown>) => readGame35(Promise.resolve({ games: [{ ...game, ...patch }], reason: null }))

describe('SDK 4.0 wire boundary', () => {
  it('only accepts bounded integer inputs and a room revision, never host facts', () => {
    const move = { id, requestId: id, sequence: 1, revision: 3, subscriptionId: null, accountId: 'player',
      action: 'move', move: 1, values: [-2147483648, 2147483647], roomVersion: 0 }
    expect(input35.parse(move)).toEqual(move)
    for (const patch of [{ elapsedMs: 1 }, { roomId: 1 }, { inventory: [] }, { roomVersion: -1 }, { values: [0.1] },
      { values: Array(9).fill(0) }, { values: [2147483648] }, { values: ['1'] }, { js: '' }, { grant: true }]) {
      expect(input35.safeParse({ ...move, ...patch }).success).toBe(false)
    }
  })
  it('prevents leaking active code before consent and rejects mixed private/shared state', async () => {
    expect((await read({}))?.games[0]).toEqual(game)
    expect(await read({ joined: false })).toBeNull()
    expect(await read({ readSubscription: true })).toBeNull()
    expect(await read({ events: ['login'] })).toBeNull()
    const paused = { ...runtime, js: '', html: '', css: '', inventoryValues: [], room: null }
    expect((await read({ runtime: paused, joined: false }))?.games[0]?.runtime).toEqual(paused)
    for (const patch of [{ ...paused, room: runtime.room }, { js: '🧩'.repeat(65537) }, { room: null }, { rooms: 1 },
      { placements: ['login'] }, { placements: ['profile','profile'] }, { inputs: [{ min: 6, max: 5 }] },
      { inventoryValues: [] }, { room: { ...runtime.room, users: ['unexpected'] } }]) {
      const bad = { ...runtime, ...patch }
      expect(await read({ runtime: bad })).toBeNull()
    }
  })
  it('requires a FullStack declaration for larger bundles, launch locations and route counts', async () => {
    const platform = { ui:'dom', routes:Array.from({length:96}, (_, i) => 'route'+i), readonly:[],
      fullstack:true, webhook:false, shared:false }
    const placements = ['plans','support','referrals','transactions','notifications','faq','promo','events']
    const app = { ...runtime, placements, js:'x'.repeat(1048576), platform }
    expect((await read({ runtime: app }))?.games[0]?.runtime?.placements).toEqual(placements)
    expect(await read({ runtime: { ...app, js:app.js+'y' } })).toBeNull()
    expect(await read({ runtime: { ...runtime, placements } })).toBeNull()
    expect(await read({ runtime: { ...app, platform:{ ...platform, replace:true } } })).not.toBeNull()
    expect(await read({ runtime: { ...runtime, platform:{ ...platform, replace:true, fullstack:undefined, routes:[] } } })).toBeNull()
    expect(await read({ runtime: { ...runtime, platform:{ ...platform, fullstack:undefined } } })).toBeNull()
    expect(await read({ runtime: { ...app, platform:{ ...platform, trust:'trusted' } } })).toBeNull()
    expect(await read({ runtime: { ...app, placements:['register'] } })).toBeNull()
    expect(await read({ runtime: app, joined:false })).toBeNull()
    for (const slot of placements) {
      const card = { id, title: label, message: label, tone: 'info', component: 'notice', runtime: slot, revision: 1 }
      const source = async () => [{ ...card, js: app.js, platform }]
      expect(await placementReader(source, true)()).toEqual([])
      expect(await placementReader(source, false)()).toEqual([card])
    }
  })
  it('accepts cache hints only for known commands and fresh accessible players', async () => {
    const list = { accountId: 'player', action: 'list', knownRuntimes: [{ id, revision: 1 }] }
    expect(input35.parse(list)).toEqual(list)
    for (const knownRuntimes of [[], [...list.knownRuntimes, ...list.knownRuntimes], [{ id, revision: 0 }], [{ id, revision: 1, js: 'x' }]]) {
      expect(input35.safeParse({ ...list, knownRuntimes }).success).toBe(false)
    }
    const cached = { ...runtime, js: '', css: '', html: '', unchanged: true }
    expect((await read({ runtime: cached }))?.games[0]?.runtime).toEqual(cached)
    expect(await read({ runtime: cached, joined: false })).toBeNull()
    expect(await read({ runtime: { ...runtime, unchanged: true } })).toBeNull()
  })
  it('accepts a private cup, rejects mixed rooms, injected players and awards outside the podium', async () => {
    const season = { ...runtime, room: null, rooms: 0,
      tournament: { days: 7, scoring: 'sum', prizes: [1] },
      league: { rank: 1, prizeLabels: [label], standings: [{ score: 2, rank: 1, self: true }] },
    }
    expect((await read({ runtime: season }))?.games[0]?.runtime).toEqual(season)
    for (const change of [{ rooms: 1, room: runtime.room }, { js: '', html: '', inventoryValues: [] },
      { league: { ...season.league, rank: 2 } }, { tournament: undefined },
      { league: { ...season.league, standings: [{ score: 4, rank: 1, self: true, userId: 'private' }] } }]) {
      expect(await read({ runtime: { ...season, ...change } })).toBeNull()
    }
    expect(await read({ runtime: season, moves: [{ label, cost: 1 }] })).toBeNull()
  })
  it('keeps launches out of guest responses and removes program fields from shared cards', async () => {
    const card = { id, title: label, message: label, tone: 'info', component: 'notice', runtime: 'home', revision: 1 }
    const source = async () => [{ ...card, inventoryValues: [4], js: 'private' }]
    expect(await placementReader(source, true)()).toEqual([])
    expect(await placementReader(source, false)()).toEqual([card])
    expect(await placementReader(async () => [{ ...card, runtime: 'auth' }], false)()).toEqual([])
  })
})
