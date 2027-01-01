// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Forms80 from '@/features/extensions/forms80'
import { apiClient } from '@/lib/api-client/transport'

const scope = { accountId: 'qa', id: 'c8f24378-b517-4a46-801d-000000000023', revision: 2, sequence: 7 }
const title = { ru: 'Форма', en: 'Contact' }
const form = {
  id: 'contact',
  title,
  host: 'forms.example.test',
  fields: [{ name: 'note', type: 'text', required: true, label: title }],
}
const response = { data: { ...scope, forms: [form], requests: [] } }
let root: ReturnType<typeof createRoot>

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = true
      },
    },
    close: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = false
        this.dispatchEvent(new Event('close'))
      },
    },
  })
  const container = document.createElement('main')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => root.render(<Forms80 scope={scope} locale="en" />))
})
afterEach(async () => {
  await act(async () => root.unmount())
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function get(label: string) {
  return [...document.querySelectorAll('button')].find(
    (btn) => btn.textContent === label || btn.getAttribute('aria-label') === label,
  )!
}
const hit = (label: string) => act(async () => get(label).click())
const enter = async (text: string) =>
  act(async () => {
    const field = document.querySelector('input[type=text]')!
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, text)
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })

it('closes promptly and drops a late prior response without replacing the new list', async () => {
  let done!: (result: typeof response) => void
  const post = vi
    .spyOn(apiClient, 'post')
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          done = resolve
        }),
    )
    .mockResolvedValueOnce({ data: { ...scope, forms: [], requests: [] } })
  await hit('Requests and status')
  await hit('Close')
  expect(post.mock.calls[0][2]?.signal?.aborted).toBe(true)
  expect(get('Requests and status').disabled).toBe(false)
  await hit('Requests and status')
  await act(async () => done(response))
  expect(document.body.textContent).toContain('No forms available')
  expect(get('Contact')).toBeUndefined()
})

it('prevents prohibited text before sending and clears consent on edit', async () => {
  const post = vi.spyOn(apiClient, 'post').mockResolvedValue(response)
  await hit('Requests and status')
  await hit('Contact')
  const consent = document.querySelector<HTMLInputElement>('input[type=checkbox]')!
  await enter('left\u202eright')
  await act(async () => consent.click())
  expect(get('Submit request').disabled).toBe(true)
  expect(document.querySelector('[aria-invalid=true]')).not.toBeNull()
  await enter('Hello')
  expect(consent.checked).toBe(false)
  await act(async () => consent.click())
  await hit('Submit request')
  expect(post).toHaveBeenCalledTimes(2)
  expect(post.mock.calls[1][1]).toMatchObject({
    ...scope,
    command: {
      type: 'submit',
      form: 'contact',
      values: { note: 'Hello' },
      host: 'forms.example.test',
      confirm: true,
    },
  })
})

it('reconciles a lost SDK 9 reply by ID without resubmitting and shares only a freshly checked decision', async () => {
  const receive = vi.fn()
  const port = { current: receive }
  await act(async () => root.render(<Forms80 scope={scope} locale="en" receiptPortRef={port} />))
  const workflow = { ...response.data, workflow: true, share: true }
  const post = vi
    .spyOn(apiClient, 'post')
    .mockResolvedValueOnce({ data: workflow })
    .mockRejectedValueOnce(new Error('timeout'))
    .mockImplementation((_url, body) => {
      const { command } = body as { command: { requestId: string } }
      return Promise.resolve({
        data: {
          ...workflow,
          requests: [
            {
              id: command.requestId,
              form: form.id,
              state: 'accepted',
              created: '2027-01-01T10:00:00.000Z',
              delivery: 'local',
              receipt: 'a'.repeat(64),
              expires: '2027-01-31T10:00:00.000Z',
            },
          ],
        },
      })
    })
  await hit('Requests and status')
  await hit('Contact')
  await enter('Private fields')
  await act(async () => document.querySelector<HTMLInputElement>('input[type=checkbox]')!.click())
  await hit('Submit request')
  expect(post).toHaveBeenCalledTimes(3)
  const {
    command: { requestId },
  } = post.mock.calls[1][1] as { command: { requestId: string } }
  expect(post.mock.calls[2][1]).toEqual({
    ...scope,
    action: 'forms',
    command: { type: 'receipt', requestId },
  })
  expect(receive).not.toHaveBeenCalled()
  const share = 'Share only form type and status with app'
  await hit(share)
  expect(receive.mock.calls).toEqual([[{ form: 'contact', state: 'accepted' }]])
  // A fresh worker must not inherit consent while the check is in flight.
  const next = vi.fn()
  await act(async () => {
    get(share).click()
    port.current = next
  })
  expect(next).not.toHaveBeenCalled()
  expect(receive).toHaveBeenCalledTimes(1)
  expect(document.body.textContent).toContain('Start the app and check access.')
  await hit(share)
  expect(next.mock.calls).toEqual([[{ form: 'contact', state: 'accepted' }]])
  port.current = receive
  post.mockResolvedValueOnce({ data: { ...workflow, share: undefined, requests: [] } })
  await hit(share)
  expect(receive).toHaveBeenCalledTimes(1)
})
