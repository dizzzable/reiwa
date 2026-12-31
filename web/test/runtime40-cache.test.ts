import { expect, it } from 'vitest'
import { hydrateRuntimes, type Game } from '../src/lib/api-client/extension-game'
import { runtimeView40 } from '../src/lib/api-client/runtime40'

const runtime = runtimeView40.parse({
  js: '/* approved */', html: '<div>Pulse</div>', css: '', width: 720, height: 300, surface: '2d',
  placements: ['profile', 'home'], audio: false, inputs: [], inventory: 1, rooms: 1,
  room: { id: 1, version: 3, values: Array(8).fill(0) }, inventoryValues: [0], serverNow: 3000, lastMoveAt: null,
})
const old = { id: 'one', revision: 7, joined: true, runtime } as Game
const cached = () => ({ ...old, runtime: { ...runtime, js: '', html: '', css: '', unchanged: true as const,
  inventoryValues: [9], room: { id: 1, version: 9, values: Array(8).fill(4) } } })
it('hydrates only the exact same live program without reusing stale facts or permissions', () => {
  expect(hydrateRuntimes([cached()], [old])[0].runtime).toEqual({
    ...runtime, room: cached().runtime.room, inventoryValues: [9],
  })
  for (const previous of [[], [{ ...old, joined: false }], [{ ...old, revision: 8 }], [{ ...old, id: 'other' }]]) {
    expect(() => hydrateRuntimes([cached()], previous)).toThrow()
  }
  const fromAnotherSdk = cached()
  Object.assign(fromAnotherSdk.runtime, {platform:{ui:'hybrid',fullstack:true,routes:[],readonly:[],shared:false,webhook:false}})
  expect(() => hydrateRuntimes([fromAnotherSdk], [old])).toThrow()
  expect(hydrateRuntimes([], [old])).toEqual([])
  expect(runtimeView40.safeParse({ ...cached().runtime, js: 'alternate' }).success).toBe(false)
  expect(runtimeView40.safeParse({ ...cached().runtime, inventoryValues: [] }).success).toBe(false)
})
