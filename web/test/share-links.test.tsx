// @vitest-environment jsdom

/**
 * «Рефералы» / «Партнёрка»: the links an account hands to a friend.
 *
 * Under «только по приглашениям» a sign-up is admitted ONLY through a
 * single-use invite token. The bot minted one; these pages handed out the
 * permanent code instead — a link that looked fine and was refused at the
 * friend's registration. Each case is one way to get it wrong again.
 */

import { useLayoutEffect, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({
  getReferralSummary: vi.fn(),
  createReferralInvite: vi.fn(),
}))
const branding = vi.hoisted(() => ({ botUsername: 'reiwa_bot' as string | null }))

vi.mock('@/lib/api-client', () => api)
vi.mock('@/hooks/use-session', () => ({ useSession: () => ({ session: { id: 'session-id-7' } }) }))
vi.mock('@/lib/branding-provider', () => ({ useBranding: () => ({ botUsername: branding.botUsername }) }))

const { useShareLinks } = await import('../src/features/referrals/use-share-links')

let seen: ReturnType<typeof useShareLinks> | null = null
function Probe() {
  const value = useShareLinks()
  useLayoutEffect(() => {
    seen = value
  })
  return null
}

let root: Root | null = null
let host: HTMLDivElement | null = null

async function mount(
  client: QueryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
): Promise<void> {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() =>
    root?.render(
      <QueryClientProvider client={client}>
        <Probe />
      </QueryClientProvider>,
    ),
  )
  for (let i = 0; i < 10; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
  }
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  api.getReferralSummary.mockReset()
  api.createReferralInvite.mockReset()
  branding.botUsername = 'reiwa_bot'
  seen = null
})

afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
})

describe('the code a share link carries', () => {
  it('is the permanent code normally, and asks for no invite', async () => {
    api.getReferralSummary.mockResolvedValue({ referralCode: 'reiwa-id-1' })
    await mount()
    expect(seen).toEqual({
      state: 'ready',
      telegramLink: 'https://t.me/reiwa_bot?start=ref_reiwa-id-1',
      webLink: `${window.location.origin}/ref/reiwa-id-1`,
      // Nothing to revoke in this mode: the permanent code is not an invite.
      inviteId: null,
    })
    expect(api.createReferralInvite).not.toHaveBeenCalled()
  })

  it('is the single-use invite under «только по приглашениям» — in BOTH links', async () => {
    api.getReferralSummary.mockResolvedValue({ referralCode: 'reiwa-id-1', admissionRequiresInvite: true })
    api.createReferralInvite.mockResolvedValue({ invite: { token: 'tok-9' } })
    await mount()
    expect(seen).toEqual({
      state: 'ready',
      telegramLink: 'https://t.me/reiwa_bot?start=ref_tok-9',
      webLink: `${window.location.origin}/ref/tok-9`,
      // The panel answered without an id, so there is no handle to revoke by.
      inviteId: null,
    })
  })

  it('carries the invite id the revoke action names, from either shape the panel answers with', async () => {
    // The cabinet can take a link back only by the invite's id, and the panel
    // answers with `{ invite: { token, id } }` or `{ token, id }`.
    api.getReferralSummary.mockResolvedValue({ admissionRequiresInvite: true })
    api.createReferralInvite.mockResolvedValue({ invite: { token: 'tok-11', id: 'inv-11' } })
    await mount()
    expect(seen).toMatchObject({ state: 'ready', inviteId: 'inv-11' })

    act(() => root?.unmount())
    api.createReferralInvite.mockResolvedValue({ token: 'tok-12', id: 'inv-12' })
    await mount()
    expect(seen).toMatchObject({ state: 'ready', inviteId: 'inv-12' })
  })

  it('reads the invite in the other shape the panel answers with too', async () => {
    api.getReferralSummary.mockResolvedValue({ admissionRequiresInvite: true })
    api.createReferralInvite.mockResolvedValue({ token: 'tok-10' })
    await mount()
    expect(seen).toMatchObject({ state: 'ready', telegramLink: 'https://t.me/reiwa_bot?start=ref_tok-10' })
  })

  it('hands out NO link when there is no invite to be had — never the permanent code', async () => {
    // ANTI-VACUITY: this is the exact fallback that was the defect.
    api.getReferralSummary.mockResolvedValue({ referralCode: 'reiwa-id-1', admissionRequiresInvite: true })
    api.createReferralInvite.mockResolvedValue({ error: 'INVITE_SLOT_LIMIT_REACHED' })
    await mount()
    expect(seen).toEqual({ state: 'unavailable' })
  })

  it('shows no link at all until the summary says which mode this is', async () => {
    // Answering from the session while the summary was in flight put the
    // permanent code on screen under «только по приглашениям» — the very link
    // the platform refuses — for as long as the summary took.
    api.getReferralSummary.mockReturnValue(new Promise(() => undefined))
    await mount()
    expect(seen).toEqual({ state: 'pending' })
    expect(api.createReferralInvite).not.toHaveBeenCalled()
  })

  it('falls back to the permanent code when the summary fails — as before it was asked', async () => {
    api.getReferralSummary.mockRejectedValue(new Error('panel down'))
    await mount()
    expect(seen).toMatchObject({ state: 'ready', telegramLink: 'https://t.me/reiwa_bot?start=ref_session-id-7' })
  })

  it('asks for the invite again on the next visit instead of reusing a cached one', async () => {
    // A friend may have spent the invite since it was fetched, and a cached
    // token is the refused link all over again. One client across both visits,
    // as in the running app, so a cache would have been there to reuse.
    api.getReferralSummary.mockResolvedValue({ admissionRequiresInvite: true })
    api.createReferralInvite.mockResolvedValueOnce({ token: 'tok-1' }).mockResolvedValueOnce({ token: 'tok-2' })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    await mount(client)
    expect(seen).toMatchObject({ telegramLink: 'https://t.me/reiwa_bot?start=ref_tok-1' })
    act(() => root?.unmount())
    await mount(client)
    expect(seen).toMatchObject({ telegramLink: 'https://t.me/reiwa_bot?start=ref_tok-2' })
  })

  it('makes both links the website one without a bot username', async () => {
    branding.botUsername = null
    api.getReferralSummary.mockResolvedValue({ referralCode: 'reiwa-id-1' })
    await mount()
    expect(seen).toMatchObject({
      state: 'ready',
      telegramLink: `${window.location.origin}/ref/reiwa-id-1`,
      webLink: `${window.location.origin}/ref/reiwa-id-1`,
    })
  })
})
