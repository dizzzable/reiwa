import { useTranslation } from 'react-i18next'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2, Link2Off } from 'lucide-react'
import { toast } from 'sonner'

import { revokeReferralInvite } from '@/lib/api-client'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'

import type { ShareLinks } from '../use-share-links'
import { InviteLinkHero } from './invite-link-hero'

/**
 * The invite hero, or what stands in its place while there is no link to show.
 *
 * Under «только по приглашениям» the link waits for the account's invite, and
 * there may be none to have — no slot left, or the panel refused. Then this
 * says so instead of handing out the permanent code, which the platform would
 * refuse at the friend's registration: a link that looks fine and fails later
 * is the defect this replaced.
 *
 * ── Why the revoke is here ────────────────────────────────────────────────
 *
 * The whole chain existed and ended nowhere: the SPA client
 * (`revokeReferralInvite`), the BFF route and the admin-client method all
 * pointed at a panel endpoint nobody had written, so revoking your own invite
 * was a 404 no matter which button you found — and this component had none.
 * The button appears only when a single-use invite actually backs the links
 * (`inviteId`), because that is the only thing there is to revoke: the
 * permanent referral code is not an invite and never expires.
 */
export function ShareLinksHero({ links, brandName }: { readonly links: ShareLinks; readonly brandName?: string | null }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()

  const revokeMutation = useMutation({
    mutationFn: (inviteId: string) => revokeReferralInvite(inviteId),
    onSuccess: () => {
      // The link this page is showing is dead now. The panel reuses a LIVE
      // invite when asked, so dropping the cached one is exactly what makes
      // the next read answer a fresh link.
      queryClient.removeQueries({ queryKey: ['referrals', 'share-invite'] })
      queryClient.invalidateQueries({ queryKey: ['referrals', 'invite-capacity'] })
      toast.success(t('referrals.revokeInviteDone'))
    },
    onError: () => toast.error(t('referrals.revokeInviteFailed')),
  })

  if (links.state === 'pending') return <Skeleton data-share-links="pending" className="h-40 w-full rounded-2xl" />
  if (links.state === 'unavailable') {
    return (
      <p data-share-links="unavailable" className="rounded-2xl border border-border/60 px-4 py-3 text-sm text-muted-foreground">
        {t('referrals.inviteLinkUnavailable')}
      </p>
    )
  }
  return (
    <>
      <InviteLinkHero telegramLink={links.telegramLink} webLink={links.webLink} brandName={brandName ?? undefined} />
      {links.inviteId ? (
        <div className="mx-5 mt-2 rounded-2xl border border-border/60 px-4 py-3">
          <p className="text-xs text-[var(--brand-muted-foreground)]">{t('referrals.revokeInviteHint')}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-2 h-7 text-xs"
            onClick={() => {
              // Confirmation is a browser prompt rather than a dialog: this is
              // a secondary, reversible-in-one-visit action, and a modal here
              // would be heavier than the thing it asks about.
              if (window.confirm(t('referrals.revokeInviteHint'))) {
                revokeMutation.mutate(links.inviteId as string)
              }
            }}
            disabled={revokeMutation.isPending}
          >
            {revokeMutation.isPending ? (
              <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Link2Off className="mr-1 h-3.5 w-3.5" />
            )}
            {t('referrals.revokeInvite')}
          </Button>
        </div>
      ) : null}
    </>
  )
}
