// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Routes, Route } from 'react-router'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'

import StudioView from '@/features/extensions/studio-view'
import ExtensionTabs from '@/features/extensions/tabs'
import { apiClient } from '@/lib/api-client/transport'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'ru' } }) }))
vi.mock('@/hooks/use-session', () => ({ useSession: () => ({ session: { id: 'a' } }) }))
vi.mock('@/lib/use-access-mode', () => ({ useAccessMode: () => ({ known: true, restricted: false }) }))

it('requires a choice, posts the current revision, refreshes progress and leaves a disabled tab', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.useFakeTimers()
  const title = { ru: 'Клуб', en: 'Club' }
  const card = { title, message: title, component: 'notice', tone: 'info', id: 'tab', revision: 3, total: 1, step: 0,
    icon: 'game', prompt: { label: title, choices: [title, title] } }
  const get = vi.spyOn(apiClient, 'get').mockResolvedValueOnce({ data: { accountId: 'a', cards: [card] } })
    .mockResolvedValueOnce({ data: { accountId: 'a', cards: [{ ...card, prompt: undefined, step: 1, score: 1, scored: 1 }] } })
    .mockResolvedValue({ data: { accountId: 'a', cards: [] } })
  const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: {} })
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const client = new QueryClient()
  const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
  try {
    await act(async () => {
      root.render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/extensions/tab']}>
        <Routes>
          <Route path="/extensions/:tabId" element={<ExtensionTabs page />} />
          <Route path="/dashboard" element={<div>Home</div>} />
        </Routes>
      </MemoryRouter></QueryClientProvider>)
    })
    await tick(20)
    const button = () => container.querySelector('section[aria-live] button') as HTMLButtonElement
    expect(button().disabled).toBe(true)
    act(() => container.querySelectorAll('input')[1].click())
    act(() => button().click())
    await tick(30)
    expect(post).toHaveBeenCalledWith('/me/extension-tabs', {
      accountId: 'a', id: 'tab', revision: 3, step: 0, choice: 1,
    }, expect.anything())
    expect(container.textContent).toContain('Верно 1/1')
    await tick(30030)
    expect(get).toHaveBeenCalledTimes(3)
    expect(container.textContent).toBe('Home')
  } finally {
    act(() => root.unmount())
    container.remove()
    client.clear()
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})

it('runs a scoped SDK 2 view with a server-confirmed value, limited links and a local preview', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const title = { ru: 'Цель', en: 'Goal' }
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const save = vi.fn().mockResolvedValue({ values: [9], sequence: 1 })
  const view = (preview: boolean) => <MemoryRouter>
    <StudioView key={String(preview)} preview={preview} side="cabinet" locale="ru" save={save}
      app={{ initial: [0], persist: true, pages: [{ title, items: [
        { type: 'metric', source: 0, label: title },
        { type: 'button', label: title, run: [{ op: 'add', value: 1, target: 0 }] },
        { type: 'link', to: 'support', label: title },
      ] }] }} />
  </MemoryRouter>
  try {
    await act(async () => root.render(view(false)))
    expect(container.querySelector('a')?.getAttribute('href')).toBe('/support')
    await act(async () => {
      container.querySelector('button')!.click()
      container.querySelector('button')!.click()
    })
    expect(save).toHaveBeenCalledTimes(1)
    expect(save).toHaveBeenCalledWith({ sequence: 0, page: 0, item: 1 })
    expect(container.querySelector('strong')?.textContent).toBe('9')
    await act(async () => root.render(view(true)))
    await act(async () => container.querySelector('button')!.click())
    expect(container.querySelector('strong')?.textContent).toBe('1')
    expect(container.querySelector('a')).toBeNull()
    expect(save).toHaveBeenCalledTimes(1)
  } finally {
    act(() => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  }
})
