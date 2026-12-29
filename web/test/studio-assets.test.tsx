// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import StudioView from '../src/features/extensions/studio-view'
import { applyEvent, sdkPermissions, studioApp } from '../src/features/extensions/studio'
import { fetchAsset } from '../src/features/extensions/asset-client'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (_key: string, opt: { defaultValue: string }) => opt.defaultValue }) }))
vi.mock('../src/features/extensions/asset-client', () => ({ fetchAsset: vi.fn() }))

const label = { ru: 'Очки', en: 'Points' }
const src = 'assets/cards/cover.png'
const app = studioApp.parse({
  initial: [2], theme: { backgroundAsset: src },
  pages: [
    { title: label, items: [
      { type: 'image', asset: src, label },
      { type: 'metric', source: 0, label },
      { type: 'button', iconAsset: src, label, page: 1, run: [{ op: 'add', value: 1, target: 0 }] },
    ] },
    { title: label, items: [{ type: 'reset', label: { ru: 'Заново', en: 'Reset' } }] },
  ],
})
const scope = { id: '39efe288-bf79-4a3c-b66c-48def01298af', revision: 1, slot: 'cabinet.tabs' }
const blob = new Blob(['fixture'], { type: 'image/png' })

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it('allows local assets and bounded reset only on the new contract', () => {
  const ui = { slots: ['cabinet.tabs'], studio: { cabinet: app } }
  expect(sdkPermissions('2.0', ui)).toBeNull()
  expect(sdkPermissions('3.3', ui)).toEqual(['run.studio'])
  const state = { sequence: 3, values: [27] }
  expect(applyEvent(app, state, { sequence: 3, page: 1, item: 0 }, {})).toEqual({ sequence: 4, values: [2] })
  expect(applyEvent(app, state, { sequence: 2, page: 1, item: 0 }, {})).toBeNull()
  expect(applyEvent(app, state, { sequence: 3, page: 1, item: 0, value: 7 }, {})).toBeNull()
  expect(state.values).toEqual([27])
})

it('deduplicates visible resources and releases every URL when changing revision or unmounting', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const create = vi.fn().mockReturnValueOnce('blob:first').mockReturnValueOnce('blob:next')
  const revoke = vi.fn()
  vi.stubGlobal('URL', class extends URL { static createObjectURL = create; static revokeObjectURL = revoke })
  const fetch = vi.mocked(fetchAsset).mockResolvedValue(blob)
  const container = document.createElement('div')
  const root = createRoot(container)
  const show = (revision: number) => act(async () => {
    root.render(<StudioView key={revision} scope={{ ...scope, revision }} app={app} side="cabinet" locale="en" />)
  })
  try {
    await show(1)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(container.querySelectorAll('img[src="blob:first"]')).toHaveLength(3)
    await show(2)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(fetch.mock.calls[0]?.[2].aborted).toBe(true)
    expect(revoke).toHaveBeenCalledWith('blob:first')
    expect(container.querySelectorAll('img[src="blob:first"]')).toHaveLength(0)
    await act(async () => { container.querySelector('button')!.click() })
    expect(container.textContent).toContain('Reset')
    await act(async () => { container.querySelectorAll('button')[1]!.click() })
    expect(container.querySelector('strong')?.textContent).toBe('2')
  } finally { act(() => root.unmount()) }
  expect(revoke).toHaveBeenCalledWith('blob:next')
})

it('never loads a resource from the network in preview or after a stale response', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const create = vi.fn().mockReturnValue('blob:preview')
  vi.stubGlobal('URL', class extends URL { static createObjectURL = create; static revokeObjectURL = vi.fn() })
  const container = document.createElement('div')
  const root = createRoot(container)
  let resolve!: (blob: Blob) => void
  const pending = new Promise<Blob>(done => { resolve = done })
  const fetch = vi.mocked(fetchAsset).mockReturnValueOnce(pending)
  try {
    await act(async () => { root.render(<StudioView app={app} scope={scope} side="cabinet" locale="en" />) })
    await act(async () => { root.render(<StudioView app={app} preview assetFiles={new Map([[src, blob]])} side="cabinet" locale="en" />) })
    await act(async () => { resolve(blob) })
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(create).toHaveBeenCalledTimes(1)
    expect(container.querySelector('.rzx-image')?.getAttribute('src')).toBe('blob:preview')
  } finally { act(() => root.unmount()) }
})
