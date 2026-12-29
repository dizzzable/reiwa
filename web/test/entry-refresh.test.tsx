// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useEntryLayout } from '@/features/auth/use-entry-layout'
import { DEFAULT_ENTRY_SETTINGS } from '@/lib/entry-settings'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ i18n: { language: 'en' } }) }))

function Page({ screen, prefill = '' }: { screen: 'login' | 'register'; prefill?: string }) {
  const { title, expanded } = useEntryLayout(screen, DEFAULT_ENTRY_SETTINGS)
  return <div data-entry-card data-expanded={expanded}>
    <h1>{title ?? 'Base'}</h1><input type="password" defaultValue={prefill} />
    <input type="checkbox" defaultChecked />
  </div>
}

function response(title?: string) {
  const copy = { ru: title, en: title }
  return Response.json(title ? [{
    title: copy, message: copy,
    auth: { layout: 'providers-first', buttons: 'rows', order: [], collapse: true },
  }] : [])
}

function delayedResponse() {
  let resolve!: (response: Response) => void
  const promise = new Promise<Response>(done => { resolve = done })
  return { promise, resolve }
}

let root: Root
const request = vi.fn<typeof fetch>()
const render = (screen: 'login' | 'register' = 'login') => act(async () => root.render(<Page key={screen} screen={screen} />))
const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const title = () => document.querySelector('h1')?.textContent

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', request.mockReset())
  root = createRoot(document.body.appendChild(document.createElement('main')))
})
afterEach(() => {
  act(() => root.unmount())
  document.body.replaceChildren()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it.each(['login', 'register'] as const)('reloads %s after disable and re-enable with no session or reload', async screen => {
  request.mockResolvedValueOnce(response('First')).mockResolvedValueOnce(response()).mockResolvedValueOnce(response('Second'))
  await render(screen)
  const input = document.querySelector('input')
  expect(title()).toBe('First')
  expect(request).toHaveBeenCalledWith('/api/v1/extension-entry/cabinet.' + screen, expect.objectContaining({
    credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
  }))
  await tick(30_000)
  expect(title()).toBe('Base')
  await tick(5_001)
  await act(async () => {
    window.dispatchEvent(new Event('focus'))
    window.dispatchEvent(new Event('pageshow'))
  })
  expect(title()).toBe('Second')
  expect(request).toHaveBeenCalledTimes(3)
  expect(document.querySelector('input')).toBe(input)
})

it('aborts on interaction and holds the layout while typing or silently autofilled', async () => {
  const late = delayedResponse()
  request.mockResolvedValueOnce(response('First')).mockReturnValueOnce(late.promise).mockResolvedValueOnce(response('Second'))
  await render()
  await tick(30_000)
  const field = document.querySelector('input')!
  field.focus()
  field.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true }))
  expect(request.mock.calls[1]?.[1]?.signal?.aborted).toBe(true)
  await act(async () => late.resolve(response('Stale')))
  await tick(30_000)
  expect(document.activeElement).toBe(field)
  field.value = 'synthetic'
  field.blur()
  await tick(30_000)
  expect(title()).toBe('First')
  expect(field.value).toBe('synthetic')
  expect(request).toHaveBeenCalledTimes(2)
  field.value = ''
  await tick(10_000)
  expect(title()).toBe('Second')
})

it('stops in the background, times out and never applies an older response to another screen', async () => {
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  const late = delayedResponse()
  request.mockReturnValueOnce(late.promise).mockResolvedValueOnce(response('Registration'))
  await render()
  await tick(90_000)
  expect(request).not.toHaveBeenCalled()
  hidden.mockReturnValue(false)
  document.dispatchEvent(new Event('visibilitychange'))
  await tick(1500)
  expect(request.mock.calls[0]?.[1]?.signal?.aborted).toBe(true)
  await render('register')
  await act(async () => late.resolve(response('Login')))
  expect(title()).toBe('Registration')
  act(() => root.render(null))
  window.dispatchEvent(new Event('focus'))
  await tick(90_000)
  expect(request).toHaveBeenCalledTimes(2)
})

it('backs off on legacy servers and detects support after an upgrade', async () => {
  request.mockResolvedValueOnce(new Response(null, { status: 404 })).mockResolvedValueOnce(response('Available'))
  await render()
  await tick(59_999)
  expect(request).toHaveBeenCalledTimes(1)
  await tick(1)
  expect(title()).toBe('Available')
})

it('does not pin an untouched auto-focused desktop form on tab switching', async () => {
  request.mockResolvedValueOnce(response('First')).mockResolvedValueOnce(response('Second'))
  await render()
  const field = document.querySelector('input')!
  field.focus()
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', ctrlKey: true }))
  window.dispatchEvent(new Event('pagehide'))
  await tick(90_000)
  expect(request).toHaveBeenCalledTimes(1)
  await act(async () => { window.dispatchEvent(new Event('pageshow')) })
  expect(title()).toBe('Second')
  expect(document.activeElement).toBe(field)
})

it('keeps prefilled fields open and retains the skin through transient failures until explicit removal', async () => {
  request.mockResolvedValueOnce(response('First')).mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(Response.json([], { headers: { 'X-Reiwa-Placements': 'unavailable' } }))
    .mockReturnValueOnce(delayedResponse().promise).mockResolvedValueOnce(response())
  await act(async () => root.render(<Page screen="login" prefill="synthetic" />))
  const field = document.querySelector('input')!
  expect(title()).toBe('First')
  expect(document.querySelector('[data-expanded]')?.getAttribute('data-expanded')).toBe('true')
  await tick(91_500)
  expect(title()).toBe('First')
  expect(request).toHaveBeenCalledTimes(4)
  await tick(30_000)
  expect(title()).toBe('Base')
  expect(document.querySelector('input')).toBe(field)
  expect(field.value).toBe('synthetic')
})
