import { useEffect, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import { useBranding } from '@/lib/branding-provider'
import {
  externalStartPath,
  externalTelegramCallbackPath,
  getExternalProviders,
  type PublicExternalProvider,
} from '@/lib/api-client'
import type { AuthLayout } from './use-entry-layout'
import { ProviderIcon } from './provider-icons'
import { cn } from '@/lib/utils'

const OAUTH_PROVIDERS = new Set(['GOOGLE', 'YANDEX', 'MAILRU'])

/**
 * Renders the enabled external sign-in options below the login / register form.
 *
 * - OAuth providers (Google/Yandex/Mail.ru) are full-page redirect links to the
 *   BFF `/start` route.
 * - Telegram has TWO modes (chosen by the operator in the admin panel):
 *   - `oidc`  → a redirect link to `/auth/ext/telegram/start` (oauth.telegram.org).
 *   - `widget`→ the official Login Widget script (needs the bot username from
 *     the public config) which redirects to the BFF callback itself.
 *
 * Renders nothing when no providers are enabled.
 */
export function ExternalAuthButtons({ className, layout, onLinks, compact }: {
  className?: string; layout?: AuthLayout; compact?: boolean; onLinks?: (available: boolean) => void
} = {}) {
  const { t } = useTranslation()
  const { botUsername } = useBranding()

  const { data: providers = [] } = useQuery<PublicExternalProvider[]>({
    queryKey: ['ext-auth', 'providers'],
    queryFn: getExternalProviders,
    staleTime: 300_000,
    retry: false,
  })

  const oauth = providers.filter((p) => OAUTH_PROVIDERS.has(p.provider))
  const telegram = providers.find((p) => p.provider === 'TELEGRAM')
  const telegramOidc = telegram?.mode === 'oidc'
  // Widget needs the bot username; OIDC does not (it redirects to Telegram).
  const telegramWidget = Boolean(telegram) && !telegramOidc && Boolean(botUsername)

  const hasLinks = oauth.length > 0 || telegramOidc
  useEffect(() => { onLinks?.(hasLinks) }, [hasLinks, onLinks])

  if (oauth.length === 0 && !telegramOidc && !telegramWidget) return null

  const adaptive = layout?.buttons === 'adaptive'
  const rows = layout?.buttons === 'rows' || (adaptive && !compact)
  const count = oauth.length + Number(telegramOidc)
  return (
    <div className={cn('flex w-full flex-col gap-3', className)}>
      {layout?.layout !== 'providers-first' && (
        <div className="flex items-center gap-3">
          <span className="h-px flex-1 bg-[color:var(--color-border-soft)]" />
          <span className="text-xs text-[color:var(--brand-muted-foreground)]">{t('auth.orContinueWith')}</span>
          <span className="h-px flex-1 bg-[color:var(--color-border-soft)]" />
        </div>
      )}
      {hasLinks && (
        <div className={cn('flex items-center justify-center', adaptive ? '@container flex-col' : rows ? 'flex-col gap-3' : 'flex-wrap gap-3')}>
          {[...oauth, ...(telegramOidc && telegram ? [telegram] : [])].sort((a, b) => {
            const rank = (id: string) => {
              const i = layout?.order.indexOf(id) ?? -1
              return i < 0 ? 99 : i
            }
            return rank(a.provider) - rank(b.provider)
          }).map((p, index) => {
            const label = t('auth.continueWith', { provider: p.displayName })
            return (
              <a key={p.provider} href={externalStartPath(p.provider)} title={label} aria-label={label}
                data-sdk-provider={adaptive ? '' : undefined}
                style={adaptive ? {
                  width: rows ? '100%' : '44px',
                  marginTop: index === 0 ? 0 : rows ? 10 : -44,
                  transform: 'translateX(' + (rows ? 0 : (index - (count - 1) / 2) * 52) + 'px)',
                } : undefined}
                className={cn('flex min-h-11 items-center justify-center border border-[color:var(--color-border-soft)] bg-[color:var(--color-surface-high)] text-(--brand-foreground) transition-colors hover:border-(--brand-ink)/50 hover:bg-[color:var(--color-surface)]',
                  layout?.providerShape === 'soft' ? 'rounded-[var(--radius-card)]' : layout?.providerShape === 'pill' ? 'rounded-full' : 'rounded-[var(--radius-pill)]',
                  adaptive && 'h-auto overflow-hidden motion-safe:transition-[width,margin-top,transform,background-color] motion-safe:duration-200 motion-reduce:transition-none',
                  rows ? 'w-full gap-2 px-4 py-2 text-sm font-semibold' : 'w-11')}>
                <ProviderIcon provider={p.provider} className="h-5 w-5 shrink-0" />
                {(rows || adaptive) && <span className={cn('text-center [overflow-wrap:anywhere]', rows ? (adaptive ? 'w-[calc(100cqw-62px)] shrink-0 motion-safe:animate-in motion-safe:fade-in' : 'flex-1') : 'sr-only')}>{label}</span>}
              </a>
            )
          })}
        </div>
      )}

      {telegramWidget && botUsername && <TelegramLoginWidget botUsername={botUsername} />}
    </div>
  )
}

/**
 * Injects the Telegram Login Widget. The widget renders its own button and,
 * on success, redirects the browser to `data-auth-url` (the BFF callback) with
 * the signed payload as query params.
 */
function TelegramLoginWidget({ botUsername }: { botUsername: string }) {
  const containerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    container.replaceChildren()
    const script = document.createElement('script')
    script.async = true
    // Telegram serves this SDK with permissive CORS. Opting in preserves the
    // actual source/stack in window.error instead of a masked "Script error.".
    script.crossOrigin = 'anonymous'
    script.src = 'https://telegram.org/js/telegram-widget.js?22'
    script.setAttribute('data-telegram-login', botUsername.replace(/^@/, ''))
    script.setAttribute('data-size', 'large')
    script.setAttribute('data-radius', '12')
    script.setAttribute('data-auth-url', `${window.location.origin}${externalTelegramCallbackPath()}`)
    script.setAttribute('data-request-access', 'write')
    container.appendChild(script)
    return () => container.replaceChildren()
  }, [botUsername])

  return <div ref={containerRef} className="flex w-full justify-center" />
}
