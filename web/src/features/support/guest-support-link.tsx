import { Link } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { LifeBuoy } from 'lucide-react'

import { getGuestSupportConfig } from '@/lib/api-client'
import { useBranding } from '@/lib/branding-provider'
import { DEFAULT_ENTRY_SETTINGS } from '@/lib/entry-settings'
import { cn } from '@/lib/utils'

/**
 * Discreet entry point to the anonymous (guest) support chat, shown on the
 * unauthenticated web auth screens (sign-in / register / recover).
 *
 * Only web users ever see those screens — Telegram Mini App users are always
 * authenticated via Telegram and are routed away from `/sign-in` — so this is
 * inherently a web-only affordance, matching the guest chat's public-web scope.
 *
 * Renders nothing until the guest-support config resolves as `enabled`, so the
 * link never appears when the operator has switched the anonymous chat off.
 * Shares the `['guest-support-config']` query key with the guest support page
 * so the config is fetched once and cached across the flow.
 *
 * The operator's «Капсула поддержки» (`entry.showSupport`, «Экран входа») is
 * read HERE rather than on each screen: the switch was honoured on the sign-in
 * and registration forms only, so the capsule stayed on the three recovery
 * screens with the capsule turned off. One owner, five screens.
 *
 * `className` lands on the capsule ITSELF, not on a wrapper: a screen that puts
 * it on the entry sheet can space and centre it without leaving an empty gap on
 * the screens where the operator has the chat switched off (this renders `null`).
 */
export function GuestSupportLink({ className }: { className?: string } = {}) {
  const { t } = useTranslation()
  const entry = useBranding().entry ?? DEFAULT_ENTRY_SETTINGS
  const { data } = useQuery({
    queryKey: ['guest-support-config'],
    queryFn: getGuestSupportConfig,
    staleTime: Infinity,
  })

  if (!entry.showSupport) return null
  if (!data?.enabled) return null

  return (
    <Link
      to="/support/guest"
      className={cn(
        'inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-1.5 text-xs text-muted-foreground backdrop-blur-xl transition-colors hover:border-(--brand-ink)/40 hover:text-foreground',
        className,
      )}
    >
      <LifeBuoy className="h-3.5 w-3.5" />
      {t('guestSupport.entry')}
    </Link>
  )
}
