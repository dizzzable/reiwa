// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { createPainter } from '@/features/extensions/scene37'
import BusinessGames from '@/features/extensions/business-games'
import { apiClient } from '@/lib/api-client/transport'
import GameStudio from '@/features/extensions/game-studio'
import { appendShot, draftKey, normalized, readDraft, reconcileDrafts, saveDraft } from '@/features/extensions/round37'
import { position37, replay37, type Scene37, type StudioView37 } from '@/lib/api-client/studio37'

const label = { ru: 'Звёзды', en: 'Stars' }
const scene: Scene37 = { id: 'stars', title: label, shots: 2, seconds: 10, intervalMs: 200, goal: 3, holdMs: 500,
  gesture: 'tap', gravity: 0, bounce: 0, wind: 0, objects: [
    { id: 'orb', kind: 'target', shape: 'circle', motion: 'none', points: 2, tone: 'accent', x: 500, y: 500,
      w: 200, h: 200, vx: 0, vy: 0, fromMs: 0, toMs: 10000 },
  ] }
const round = { sceneId: 'stars', id: '701f4141-eeff-460b-8ad5-3103d098b218', seed: 1, start: 1000, serverNow: 3000, deadline: 11000 }
const studio: StudioView37 = {
  config: { scenes: [scene], sprites: [], tournament: { days: 7, scoring: 'sum', prizes: [1] } },
  rank: null, prizeLabels: [label], lastScore: 0, standings: [], round,
}
const preview: StudioView37 = {
  ...studio, round: null, rank: 1, standings: [{ rank: 1, score: 100, self: true }],
  config: { ...studio.config, scenes: [scene, { ...scene, id: 'flight', title: { ru: 'Полёт', en: 'Flight' }, gesture: 'launch' }] },
}

function context() {
  const gradient = { addColorStop: vi.fn() }
  return {
    save: vi.fn(), restore: vi.fn(), fillRect: vi.fn(), clearRect: vi.fn(),
    setTransform: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(),
    stroke: vi.fn(), fill: vi.fn(), arc: vi.fn(), rect: vi.fn(), setLineDash: vi.fn(),
    drawImage: vi.fn(), translate: vi.fn(), rotate: vi.fn(), createLinearGradient: () => gradient,
  }
}
function harness() {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const client = new QueryClient()
  const finish = vi.fn(), start = vi.fn(), claim = vi.fn()
  async function render(view: StudioView37, pending = false) {
    await act(async () => root.render(<QueryClientProvider client={client}>
      <GameStudio gameId="game" revision={2} locale="en" studio={view} pending={pending}
        remaining={2} finish={finish} start={start} claim={claim} />
    </QueryClientProvider>))
  }
  function button(label: string) {
    const node = Array.from(host.querySelectorAll('button')).find(b => b.textContent?.includes(label))
    if (!node) throw Error(label)
    return node
  }
  function pointer(type: string, x: number, y: number) {
    const e = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 })
    Object.defineProperties(e, { pointerId: { value: 1 }, isPrimary: { value: true } })
    act(() => { host.querySelector('canvas')?.dispatchEvent(e) })
  }
  function key(type: string, value: string) {
    act(() => { host.querySelector('canvas')?.dispatchEvent(new KeyboardEvent(type, { key: value, bubbles: true })) })
  }
  const time = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
  function close() {
    act(() => root.unmount())
    client.clear()
    host.remove()
  }
  return { host, render, button, pointer, key, time, close, finish, start, claim }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(30, 40, 200, 200))
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context() as unknown as CanvasRenderingContext2D)
  sessionStorage.clear()
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('selects one scene with clear tournament claims, no automatic start or claim', async () => {
  const h = harness()
  try {
    await h.render(preview)
    expect(h.host.textContent).toContain('Total score')
    expect(h.host.textContent).toContain('You')
    expect(h.claim).not.toHaveBeenCalled()
    act(() => h.button('Flight').click())
    expect(h.start).not.toHaveBeenCalled()
    act(() => h.button('Start round').click())
    expect(h.start).toHaveBeenCalledWith('flight')
    act(() => h.button('Claim previous').click())
    expect(h.claim).toHaveBeenCalledOnce()
    await h.render(preview, true)
    expect(h.button('Start round').disabled).toBe(true)
    expect(h.button('Claim previous').disabled).toBe(true)
  } finally { h.close() }
})

it('normalizes pointer contacts, ignores cancellation and restores only server-bound partial input', async () => {
  const h = harness()
  try {
    await h.render(studio)
    h.pointer('pointerdown', 130, 140)
    h.pointer('pointercancel', 130, 140)
    h.pointer('pointerdown', 130, 140)
    h.pointer('pointerup', 130, 140)
    expect(h.host.textContent).toContain('1 / 2')
    const key = draftKey('game', 2, round)
    expect(readDraft(scene, round, key).score).toBe(2)
    expect(readDraft(scene, round, draftKey('game', 3, round)).samples.length).toBe(0)
    await h.render(preview)
    await h.render({ ...studio, round: { ...round, serverNow: 3600 } })
    expect(h.host.textContent).toContain('1 / 2')
    h.key('keydown', 'Enter')
    h.key('keyup', 'Enter')
    expect(h.finish).toHaveBeenCalledWith(round.id, [[500, 500, 500, 500, 2000, 2000], [500, 500, 500, 500, 2600, 2600]])
    h.key('keydown', 'Enter')
    h.key('keyup', 'Enter')
    expect(h.finish).toHaveBeenCalledOnce()
    await h.render(preview)
    await h.render({ ...studio, round: { ...round, serverNow: 3700 } })
    expect(h.button('Retry submission')).toBeTruthy()
    expect(h.finish).toHaveBeenCalledOnce()
  } finally { h.close() }
})

it.each(['swipe', 'launch', 'hold'] as const)('supports %s with arrow keys and rejects short presses', async gesture => {
  const h = harness()
  try {
    const scene2 = { ...scene, shots: 1, gesture }
    await h.render({ ...studio, config: { ...studio.config, scenes: [scene2] } })
    h.key('keydown', ' ')
    h.key('keyup', ' ')
    expect(h.finish).not.toHaveBeenCalled()
    h.key('keydown', ' ')
    if (gesture !== 'hold') h.key('keydown', 'ArrowRight')
    await h.time(500)
    h.key('keyup', ' ')
    expect(h.finish).toHaveBeenCalledWith(round.id, [[500,500,gesture === 'hold' ? 500 : 550,500,2000,2500]])
    expect(replay37(scene2, h.finish.mock.calls[0][1], 2500, 1)?.hits).toEqual(1)
  } finally { h.close() }
})

it('uses a fresh server clock without resetting an active timer and never submits after expiry', async () => {
  const h = harness()
  try {
    await h.render(studio)
    await h.time(3000)
    await h.render({ ...studio, round: { ...round, serverNow: 1500 } })
    await h.time(200)
    expect(h.host.querySelector('[role=timer]')?.textContent).toContain('5 s')
    await h.render({ ...studio, round: { ...round, serverNow: 10950 } })
    await h.time(100)
    expect(h.host.querySelector('[role=timer]')?.textContent).toContain('0 s')
    h.key('keydown', ' ')
    h.key('keyup', ' ')
    expect(h.finish).not.toHaveBeenCalled()
  } finally { h.close() }
})

it('discards tampered, oversized and future input and refuses overlapping samples', () => {
  const key = draftKey('game',1,round)
  sessionStorage.setItem(key, '[]'.repeat(10000))
  expect(readDraft(scene, round, key).samples).toHaveLength(0)
  saveDraft(key, [[20,20,20,20,1999,2345]])
  expect(readDraft(scene, round, key).samples).toHaveLength(0)
  saveDraft(key, [[500,500,500,500,1800,1900]])
  const loaded = readDraft(scene, round, key)
  expect(appendShot(scene, 1, loaded, [500,500,500,500,1899,2300])).toBeNull()
  expect(normalized(new DOMRect(10,20,0,0), 40, 50)).toBeNull()
  expect(position37(scene.objects[0], 500, 1).visible).toBe(true)
})

it('clears only orphaned game drafts on revocation and preserves unrelated browser state', () => {
  const active = draftKey('game', 2, round)
  const expired = draftKey('game', 1, round)
  saveDraft(active, [[20,20,20,20,50,100]])
  saveDraft(expired, [[20,20,20,20,50,100]])
  sessionStorage.setItem('test-other', 'keep')
  reconcileDrafts([{ id: 'game', revision: 2, studio }])
  expect(sessionStorage.getItem(expired)).toBeNull()
  expect(sessionStorage.getItem(active)).not.toBeNull()
  reconcileDrafts([])
  expect(sessionStorage.getItem(active)).toBeNull()
  expect(sessionStorage.getItem('test-other')).toBe('keep')
})

it('does not spend a turn if the game board cannot be drawn', async () => {
  const h = harness()
  try {
    await h.render(preview)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    act(() => h.button('Start round').click())
    expect(h.start).not.toHaveBeenCalled()
    expect(h.host.querySelector('[role=alert]')?.textContent).toContain('not been used')
  } finally { h.close() }
})

it.each(['null', 'throw'])('restores a resumed round when its own canvas fails with %s', async mode => {
  const h = harness()
  try {
    saveDraft(draftKey('game', 2, round), [[500,500,500,500,1000,1000]])
    const canvas = vi.spyOn(HTMLCanvasElement.prototype, 'getContext')
    if (mode === 'null') canvas.mockReturnValueOnce(null)
    else canvas.mockImplementationOnce(() => { throw Error('Canvas disabled') })
    await h.render(studio)
    expect(h.host.querySelector('canvas')).toBeNull()
    expect(h.host.querySelector('[role=alert]')?.textContent).toContain('timer is still running')
    await h.time(1200)
    act(() => h.button('Restore board').click())
    expect(h.host.querySelector('[role=timer]')?.textContent).toContain('7 s')
    expect(h.host.textContent).toContain('1 / 2')
    h.key('keydown', 'Enter')
    act(() => { h.host.querySelector('canvas')?.dispatchEvent(new Event('contextlost')) })
    act(() => h.button('Restore board').click())
    h.key('keyup', 'Enter')
    expect(h.finish).not.toHaveBeenCalled()
    h.key('keydown', 'Enter')
    h.key('keyup', 'Enter')
    expect(h.finish).toHaveBeenCalledWith(round.id, [[500,500,500,500,1000,1000], [500,500,500,500,3200,3200]])
    expect(h.start).not.toHaveBeenCalled()
  } finally { h.close() }
})

it('blocks retry after the deadline even before the next timer tick', async () => {
  const h = harness()
  try {
    const key = draftKey('game', 2, round)
    saveDraft(key, [[500,500,500,500,1000,1000], [500,500,500,500,1500,1500]])
    await h.render({ ...studio, round: { ...round, serverNow: round.deadline - 50 } })
    await h.time(60)
    act(() => h.button('Retry submission').click())
    expect(h.finish).not.toHaveBeenCalled()
    await h.time(100)
    expect(sessionStorage.getItem(key)).toBeNull()
  } finally { h.close() }
})

it('decodes pixel frames without URLs and freezes decorative animation under reduced motion', () => {
  const el = document.createElement('canvas')
  const painted = context()
  vi.spyOn(el, 'getContext').mockReturnValue(painted as unknown as CanvasRenderingContext2D)
  const draw = createPainter(el, { ...scene, objects: [{ ...scene.objects[0], sprite: 'ring', motion: 'spin' }] },
    [{ id: 'ring', fps: 2, frames: [['.1'], ['21']] }], 1)
  const sight = { cursor: { x: 200, y: 200 } }
  draw?.(100, sight, false)
  draw?.(650, sight, false)
  draw?.(660, sight, true)
  const frames = painted.drawImage.mock.calls.map(args => args[0])
  expect(frames).toHaveLength(3)
  expect(frames[0]).toBeInstanceOf(HTMLCanvasElement)
  expect(frames[1]).not.toBe(frames[0])
  expect(frames[2]).toBe(frames[0])
  expect(painted.rotate).toHaveBeenCalledTimes(2)
})

it('shows a dashed launch prediction and uses the same simulated path for impact', () => {
  const el = document.createElement('canvas')
  const painted = context()
  vi.spyOn(el, 'getContext').mockReturnValue(painted as unknown as CanvasRenderingContext2D)
  const draw = createPainter(el, { ...scene, gesture: 'launch', gravity: 300, wind: 100 }, [], 1)
  draw?.(500, { cursor: { x: 270, y: 70 }, press: { x: 90, y: 70, pointer: 1, at: 100 } }, false)
  expect(painted.setLineDash).toHaveBeenCalledWith([6,18])
  expect(painted.lineTo.mock.calls.length).toBeGreaterThan(10)
})

const auth = vi.hoisted(() => ({ account: 'first' }))
vi.mock('@/hooks/use-session', () => ({
  SESSION_QUERY_KEY: ['session'], useSession: () => ({ session: { id: auth.account } }),
}))
vi.mock('@/lib/use-access-mode', () => ({
  useAccessMode: () => ({ known: true, restricted: false, purchasesBlocked: false }),
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ i18n: { language: 'en' } }) }))

it('recovers a lost finish via list and never exposes the prior round to another account', async () => {
  const post = vi.spyOn(apiClient, 'post')
  auth.account = 'first'
  const id = 'ae048252-d568-45bd-a995-8b332bb70d2a'
  const game = { id, revision: 1, sequence: 3, title: label, message: label, moves: [{ label, cost: 0 }, { label, cost: 0 }],
    events: [], readUser: false, readSubscription: false, joined: true, requiresSubscription: true,
    subscriptionId: 'sub-B', subscriptions: [{ id: 'sub-B', name: 'B' }], state: [0, 0, 0], labels: [label, label, label],
    remaining: 0, points: null, leaders: [], last: null, studio: { ...studio, config: { ...studio.config, scenes: [{ ...scene, shots: 1 }] } } }
  post.mockResolvedValueOnce({ data: { games: [game], reason: null } })
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ data: null })
    .mockResolvedValueOnce({ data: { games: [game], reason: null } })
    .mockResolvedValueOnce({ data: { games: [], reason: null } })
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const client = new QueryClient()
  const render = async () => {
    await act(async () => root.render(<QueryClientProvider client={client}><BusinessGames selectedId={id}/></QueryClientProvider>))
    await act(async () => { await vi.advanceTimersByTimeAsync(15) })
  }
  try {
    await render()
    const field = host.querySelector('canvas')
    expect(field).toBeTruthy()
    await act(async () => {
      field?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }))
      field?.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'Enter' }))
    })
    await act(async () => { await vi.advanceTimersByTimeAsync(15) })
    expect(post).toHaveBeenCalledTimes(3)
    expect(post.mock.calls[1][1]).toMatchObject({ accountId: 'first', action: 'finish', id, roundId: round.id,
      subscriptionId: 'sub-B', revision: 1, sequence: 3, samples: [[500,500,500,500,2000,2000]] })
    expect(post.mock.calls[2][1]).toEqual({ action: 'list', accountId: 'first' })
    expect(host.querySelector('canvas')).toBeNull()
    expect(sessionStorage.getItem(draftKey(id, 1, round))).not.toBeNull()
    const check = host.querySelector('button')
    expect(check?.textContent).toContain('Check game status')
    await act(async () => { check?.click() })
    await act(async () => { await vi.advanceTimersByTimeAsync(15) })
    expect(post.mock.calls[3][1]).toEqual({ action: 'list', accountId: 'first' })
    expect(host.textContent).toContain('Retry submission')
    auth.account = 'second'
    await render()
    expect(post.mock.calls[4][1]).toEqual({ action: 'list', accountId: 'second' })
    expect(host.querySelector('canvas')).toBeNull()
    expect(host.textContent).not.toContain('Retry submission')
    expect(sessionStorage.getItem(draftKey(id, 1, round))).toBeNull()
  } finally {
    act(() => root.unmount())
    client.clear()
    host.remove()
  }
})
