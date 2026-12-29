import { useState, useEffect, useCallback, useRef, type FormEvent } from 'react'
import { Link, useNavigate, useLocation, useSearchParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { motion } from 'motion/react'
import { useTranslation } from 'react-i18next'
import { EntryBackground } from '@/components/ui/entry-background'
import { EntryBrandTile } from '@/components/ui/entry-brand-tile'
import { PressLink } from '@/components/ui/press-link'
import { PressPlate } from '@/components/ui/press-plate'
import { StadiumButton } from '@/components/ui/stadium-button'
import { login } from '@/lib/api-client'
import { hashPassword } from '@/lib/crypto'
import { SESSION_QUERY_KEY } from '@/hooks/use-session'
import { EntryDecoration } from './entry-decoration'
import { useEntryLayout } from './use-entry-layout'
import { EntryFormToggle } from './entry-form-toggle'
import { ExternalAuthButtons } from './external-auth-buttons'
import { EntryVisualPane } from './entry-visual'
import { GuestSupportLink } from '@/features/support/guest-support-link'
import { GuestTariffsLink } from '@/features/plans/guest-tariffs-link'
import { keepQuery } from '@/lib/keep-query'
import { DEFAULT_ENTRY_SETTINGS } from '@/lib/entry-settings'
import { entryFrame } from './entry-frame'
import { EntryLanguage } from './entry-language'
import { entrySubtitle, entryTitle } from '@/lib/entry-copy'
import { cn } from '@/lib/utils'
import { nextDestinationQuery, postAuthDestination, readNextDestination } from '@/lib/next-destination'
import { useBranding } from '@/lib/branding-provider'
import { useAccessMode } from '@/lib/use-access-mode'
import { readSignInHandoff } from './password-reset-api'
import { MAIN_CONTENT_ID, SkipToContentLink } from '@/components/layout/skip-to-content-link'

// Autofocusing the username field on a touch device raises the iOS keyboard in
// the middle of the mount animation (viewport shrink vs. entrance motion, plus
// an instant focus-zoom). Only a precise-pointer device — desktop, where a
// hardware keyboard is already attached — keeps the convenience.
const autoFocusFinePointer =
  typeof window !== 'undefined' && window.matchMedia('(pointer: fine)').matches

/**
 * Where a successful password sign-in goes: a step the SERVER requires, then
 * the page the visitor was going to, then the dashboard.
 *
 * What `redirectUrl` can be, read at the source: the panel's login answer
 * carries no redirect at all (`WebAuthLoginResultInterface`), and the BFF's
 * `POST /auth/login` sets `/change-password` when a password change is forced
 * — handled before this is asked — and `/dashboard` otherwise. So today it is
 * only ever the default, and `next` wins. Anything else a server says here one
 * day is a step it requires, so it goes first and `next` rides along with it.
 */
// Shared with the sign-up's own sign-in (`register-page.tsx`), which continues
// to `next` by the same rule (`lib/next-destination.ts`).
const signInDestination = postAuthDestination

export default function SignInPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const location = useLocation()

  // A login handed over in navigation state — after a password reset whose
  // automatic sign-in did not go through — is typed in already.
  const [prefilledLogin] = useState(() => readSignInHandoff(location.state))
  const [username, setUsername] = useState(prefilledLogin)
  const [password, setPassword] = useState('')
  const [validate, setValidate] = useState(false)
  const missingUsername = validate && !username.trim()
  const missingPassword = validate && !password
  const [error, setError] = useState<string | null>(null)
  // The account has no password yet (imported without one): where its reset
  // link went. Not an error — the way in for the real owner.
  const [passwordNotSet, setPasswordNotSet] = useState<PasswordNotSetDelivery | null>(null)
  // `entry` is read defensively: the provider always supplies it, but a caller
  // that paints this page with a partial branding context (an older build's
  // mock, a screen test) must still get the SHIPPED composition rather than a
  // crash on the first switch it reads.
  const brandingContext = useBranding()
  const { botUsername, branding } = brandingContext
  const layout = useEntryLayout('login', brandingContext.entry ?? DEFAULT_ENTRY_SETTINGS, location.state)
  const { entry } = layout
  const frame = entryFrame(entry)
  // With e-mail registration on, an address signs in through this same field —
  // the panel takes it as the login. The field, its name and what is sent stay
  // one: only the words say that both identifiers work.
  const { emailRegistration, registrationBlocked } = useAccessMode()
  const acceptsEmail = emailRegistration === true
  // «Создать аккаунт» is not merely an operator preference: a closed
  // registration makes the link a dead end, so it goes away whatever the
  // branding section says.
  const showCreateAccount = entry.showCreateAccount && !registrationBlocked
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [rateLimitSeconds, setRateLimitSeconds] = useState(0)
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  // Capture a new redirect once, including a second login on this same page.
  const retrySeconds = Number.parseInt(searchParams.get('retry_after') ?? '', 10)
  const limited = searchParams.get('rate_limited') === '1' && Number.isSafeInteger(retrySeconds) && retrySeconds > 0
  const externalError = searchParams.get('error')
  const [handledLocation, setHandledLocation] = useState<string | null>(null)
  if ((limited || externalError) && handledLocation !== location.key) {
    setHandledLocation(location.key)
    if (limited) {
      setRateLimitSeconds(retrySeconds)
      setError('auth.rateLimited')
    } else {
      setError(externalError === 'denied'
        ? 'auth.errorExternalDenied'
        : externalError === 'ext_email_unverified'
          ? 'auth.errorExternalEmailUnverified'
          : 'auth.errorExternal')
    }
  }
  useEffect(() => {
    if (!limited && !externalError) return
    const next = new URLSearchParams(searchParams)
    if (limited) {
      next.delete('rate_limited')
      next.delete('retry_after')
    }
    if (externalError) next.delete('error')
    setSearchParams(next, { replace: true })
  }, [externalError, limited, searchParams, setSearchParams])

  // Countdown timer for rate limiting
  useEffect(() => {
    if (rateLimitSeconds <= 0) {
      if (timerRef.current) {
        clearInterval(timerRef.current)
        timerRef.current = null
      }
      return
    }

    timerRef.current = setInterval(() => {
      setRateLimitSeconds((prev) => {
        if (prev <= 1) {
          setError(null)
          return 0
        }
        return prev - 1
      })
    }, 1000)

    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current)
        timerRef.current = null
      }
    }
  }, [rateLimitSeconds])

  const handleSubmit = useCallback(
    async (e: FormEvent) => {
      e.preventDefault()

      // Don't submit if rate limited
      if (rateLimitSeconds > 0) return

      // Basic client-side validation
      const trimmedUsername = username.trim()
      setValidate(true)
      if (!trimmedUsername || !password) {
        setError(null)
        setPasswordNotSet(null)
        e.currentTarget.querySelector<HTMLInputElement>(!trimmedUsername ? '#signin-username' : '#signin-password')?.focus()
        return
      }
      setValidate(false)

      setError(null)
      setPasswordNotSet(null)
      setIsSubmitting(true)

      try {
        // BOTH SHAPES GO: the password itself — the panel verifies it and
        // re-saves the row in the plain-text shape — and its SHA-256, which is
        // what an account whose row still holds `scrypt(sha256(password))`
        // needs to sign in. A captured request is no longer a password once the
        // account has been through here.
        const passwordHash = await hashPassword(password)

        const response = await login({
          username: trimmedUsername,
          password,
          passwordHash,
        })

        if (response.success) {
          // Invalidate session query to refetch
          await queryClient.invalidateQueries({ queryKey: SESSION_QUERY_KEY })

          // Where the visitor was going when sign-in stopped them — a push, a
          // bot button, a bookmark to a cabinet page — carried here as `?next=`
          // by the pages in between, and checked by the rule every hop shares.
          const nextDestination = readNextDestination()
          if (response.requiresPasswordChange) {
            // The server's required step first. The destination rides along,
            // and the change-password page continues to it afterwards.
            navigate(`/change-password${nextDestinationQuery(nextDestination)}`, { replace: true })
          } else {
            navigate(signInDestination(response.redirectUrl, nextDestination), { replace: true })
          }
        }
      } catch (err: unknown) {
        const notSet = isAxiosError(err) ? readPasswordNotSet(err.response?.data) : null
        if (notSet !== null) {
          setPasswordNotSet(notSet)
        } else if (isAxiosError(err) && err.response?.status === 429) {
          // Rate limited — extract retryAfter from response body
          const retryAfter = err.response.data?.retryAfter
          const seconds = typeof retryAfter === 'number' && retryAfter > 0 ? retryAfter : 60
          setRateLimitSeconds(seconds)
          setError('auth.rateLimited')
        } else {
          // Generic error — never reveal which field is wrong
          setError('auth.invalidCredentials')
        }
      } finally {
        setIsSubmitting(false)
      }
    },
    [username, password, rateLimitSeconds, navigate, queryClient],
  )

  const canFold = layout.fold && !prefilledLogin && !validate && !error && !passwordNotSet && !isSubmitting
  const folded = canFold && !layout.expanded
  const isFormDisabled = isSubmitting || rateLimitSeconds > 0

  return (
    // The page is its own scroller: html/body/#root are locked to
    // `100dvh; overflow:hidden`, and the iOS keyboard shrinks only the visual
    // viewport — with no inner scroll container WebKit jerks the layout
    // viewport to reveal the focused input. `min-h-full` + justify-center on
    // the inner column keeps content centered while the keyboard is closed.
    <div className="scroll-area entry-scroller relative h-dvh overflow-x-hidden bg-(--brand-bg-primary) px-4">
      <SkipToContentLink />
      <EntryBackground intensity="medium" />

      <main
        id={MAIN_CONTENT_ID}
        tabIndex={-1}
        className={frame.main}
      >
        <div className={frame.column}>
          {/* Logo — the operator can take the mark off the screen. */}
          {entry.showLogo && <EntryBrandTile />}

        {/* The entry sheet. Everything the visitor acts on — the title, the
            fields, the primary action and the two secondary ones — sits on one
            piece of glass over the background. `sheet: 'none'` drops the glass
            and leaves the form on the operator's background; the paddings stay,
            so the fields do not shift when it is switched off. Opacity-only
            entrance: the glass inputs inside carry backdrop-filter, and moving
            them (y-slide) re-blurs their backdrop every frame on WebKit. */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.15 }}
          className={frame.card}
          // The planet beside the form stands level with this card (`entry-visual.tsx`).
          data-entry-card
          data-sdk-banner={layout.decoration ? '' : undefined}
          data-sdk-entry={layout.skin ? '' : undefined}
          style={layout.skin}
        >
          {layout.decoration && <EntryDecoration {...layout.decoration} />}
          <EntryLanguage locales={brandingContext.locales} />
          <div className="text-center">
            <h1 className="text-2xl font-bold tracking-wide text-[color:var(--brand-foreground)]">
              {layout.title ?? entryTitle(entry, t('auth.signInTitle'))}
            </h1>
            {entry.showSubtitle && (
              <p className="mt-1 text-sm text-[color:var(--brand-muted-foreground)]">
                {layout.subtitle ?? entrySubtitle(entry, t('auth.signInDescription'))}
              </p>
            )}
          </div>

          {entry.showProviders && layout.first && (
            <ExternalAuthButtons className="mt-5" layout={layout.auth} onLinks={layout.setLinks} compact={!folded} />
          )}
          {canFold && <EntryFormToggle expanded={!folded} toggle={() => layout.setExpanded(folded)} />}

          {/* Form. Opacity-only entrance, same reason as the sheet above. */}
          <div id={layout.auth?.buttons === 'adaptive' ? 'entry-credentials' : undefined} className={layout.auth?.buttons === 'adaptive' ? 'grid motion-safe:transition-[grid-template-rows,opacity] motion-safe:duration-200' : 'contents'}
            style={layout.auth?.buttons === 'adaptive' ? { gridTemplateRows: folded ? '0fr' : '1fr', opacity: folded ? 0 : 1 } : undefined}
            inert={folded}>
          <div className={layout.auth?.buttons === 'adaptive' ? 'min-h-0 overflow-clip' : 'contents'}>
          <motion.form
            id={layout.auth?.buttons !== 'adaptive' ? 'entry-credentials' : undefined}
            hidden={folded && layout.auth?.buttons !== 'adaptive'}
            style={folded && layout.auth?.buttons !== 'adaptive' ? { display: 'none' } : undefined}
            onInput={() => layout.setExpanded(true)}
            onPointerDown={() => layout.setExpanded(true)}
            onKeyDown={() => layout.setExpanded(true)}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.25 }}
            onSubmit={handleSubmit}
            className="mt-5 flex w-full flex-col gap-4"
            noValidate
          >
          {/* Username field */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="signin-username" className="text-sm font-medium text-[color:var(--brand-muted-foreground)]">
              {t(acceptsEmail ? 'auth.usernameOrEmail' : 'auth.username')}
            </label>
            <input
              id="signin-username"
              required
              aria-invalid={missingUsername || undefined}
              aria-describedby={missingUsername ? 'signin-username-hint' : undefined}
              name="username"
              type="text"
              autoComplete="username"
              autoFocus={autoFocusFinePointer && prefilledLogin === ''}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              disabled={isFormDisabled}
              placeholder={t(acceptsEmail ? 'auth.usernameOrEmailPlaceholder' : 'auth.usernamePlaceholder')}
              className="glass-input h-11 w-full rounded-xl px-4 text-sm disabled:opacity-50"
            />
            {missingUsername && <p id="signin-username-hint" role="alert" className="text-sm text-(--brand-foreground)">{t(acceptsEmail ? 'auth.identifierMissing' : 'auth.usernameMissing')}</p>}
          </div>

          {/* Password field */}
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-1">
            <label htmlFor="signin-password" className="text-sm font-medium text-[color:var(--brand-muted-foreground)]">
              {t('auth.password')}
            </label>
            {layout.auth?.accountButton === 'accent' && (
              <Link to={keepQuery('/recover')} className="text-sm text-(--brand-ink-text) underline">{t('auth.forgotPasswordButton')}</Link>
            )}
            </div>
            <input
              id="signin-password"
              required
              aria-invalid={missingPassword || undefined}
              aria-describedby={missingPassword ? 'signin-password-hint' : undefined}
              name="password"
              type="password"
              autoComplete="current-password"
              autoFocus={autoFocusFinePointer && prefilledLogin !== ''}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={isFormDisabled}
              placeholder={t('auth.passwordPlaceholder')}
              className="glass-input h-11 w-full rounded-xl px-4 text-sm disabled:opacity-50"
            />
            {missingPassword && <p id="signin-password-hint" role="alert" className="text-sm text-(--brand-foreground)">{t('auth.passwordMissing')}</p>}
          </div>

          {/* No password set yet: where the link to set one went. */}
          {passwordNotSet !== null && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              className="flex flex-col items-center gap-3 rounded-xl border border-(--brand-ink)/30 bg-(--brand-ink)/10 px-4 py-3 text-center text-sm text-[color:var(--brand-foreground)]"
              role="status"
              data-testid="signin-password-not-set"
              data-delivery={passwordNotSet}
            >
              <p>{t(PASSWORD_NOT_SET_COPY[passwordNotSet])}</p>
              {passwordNotSet === 'bot' && botShortcut(botUsername) !== null && (
                <a
                  href={botShortcut(botUsername) ?? undefined}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-(--brand-ink-text) hover:brightness-110"
                  data-testid="signin-password-not-set-bot"
                >
                  {t('auth.passwordNotSet.openBot')}
                </a>
              )}
            </motion.div>
          )}

          {/* Error display */}
          {error && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-center text-sm text-red-400"
              role="alert"
            >
              {rateLimitSeconds > 0
                ? t('auth.rateLimited', { seconds: rateLimitSeconds })
                : t(error)}
            </motion.div>
          )}

          {/* Submit button. The press «dent» of the landing cards: the wrapper
              is the static zone, the plate inside dents under the cursor; the
              name of the service is stencilled inside the pill and lit by the
              torch under the cursor. */}
          <PressPlate className="w-full">
            <StadiumButton
              type="submit"
              variant="primary"
              size="lg"
              fullWidth
              className="entry-sign-in"
              aria-label={isSubmitting ? t('auth.signingIn') : undefined}
              aria-busy={isSubmitting}
              loading={isSubmitting}
              disabled={isFormDisabled}
              watermark={branding.brandName}
            >
              {isSubmitting ? t('auth.signingIn') : t('auth.signInButton')}
            </StadiumButton>
          </PressPlate>

          {/* Secondary actions sit right under the primary one: recovery on the
              left, account creation on the right. Same dent + holographic
              watermark + brand tint as the CTA, only smaller — the hierarchy is
              carried by size, not by a second hue.

              BOTH HALVES MUST LOOK LIKE A PAIR, at every width and in every
              language. With the pill's default `md` padding «Создать аккаунт»
              needs ~168 px and a 320–360 px phone gives each half ~135–158, so
              the label wrapped while «Забыли пароль» did not, and the row sat
              out of level. The type and the padding therefore shrink with the
              column (`text-[13px] px-3`), and the shared recipe forbids the
              break outright (`whitespace-nowrap` in `stadiumClasses`): 13 px of
              «Создать аккаунт» plus this padding is ~124 px, so even a 320 px
              screen keeps one line. English and German measure shorter. */}
          {layout.auth?.accountButton !== 'accent' && <div className={cn('grid gap-3', showCreateAccount ? 'grid-cols-2' : 'grid-cols-1')}>
            <PressPlate className="min-w-0">
              <PressLink
                to={keepQuery('/recover')}
                variant="secondary"
                size="md"
                className="px-3 text-[13px] sm:px-4 sm:text-sm"
                watermark={branding.brandName}
              >
                {t('auth.forgotPasswordButton')}
              </PressLink>
            </PressPlate>
            {showCreateAccount && (
              <PressPlate className="min-w-0">
                <PressLink
                  to={keepQuery('/register')} state={layout.nextFrame}
                  variant="secondary"
                  size="md"
                  className="px-3 text-[13px] sm:px-4 sm:text-sm"
                  watermark={branding.brandName}
                >
                  {t('auth.createAccount')}
                </PressLink>
              </PressPlate>
            )}
          </div>}
          </motion.form>
          </div></div>
          {showCreateAccount && layout.auth?.accountButton === 'accent' && (
            <Link to={keepQuery('/register')} state={layout.nextFrame} className="mt-4 flex min-h-11 w-full items-center justify-center rounded-[var(--radius-pill)] border border-(--brand-primary) bg-(--brand-primary)/15 px-3 text-center text-sm font-semibold text-(--brand-foreground) transition-colors hover:bg-(--brand-primary)/25">
              {t('auth.createAccount')}
            </Link>
          )}
          {folded && showCreateAccount && layout.auth?.accountButton !== 'accent' && (
            <PressPlate className="mt-4 w-full">
              <PressLink to={keepQuery('/register')} state={layout.nextFrame} variant="secondary" size="md" watermark={branding.brandName}>
                {t('auth.createAccount')}
              </PressLink>
            </PressPlate>
          )}

          {/* EVERYTHING THE VISITOR CAN PRESS IS ON THE ONE SHEET (owner,
              04.12.2026): the divider, the providers and the way out used to
              sit under the glass as loose buttons, so the screen read as a form
              with things scattered beneath it. They live on the same piece of
              glass now, in the same padding, which is what makes it one tile.

              Both blocks own their vertical rhythm instead of a wrapper doing
              it: each renders NOTHING when its feature is off, and a wrapper's
              margin would then leave an empty band (or an empty capsule-height
              gap) where the operator has no providers and no guest chat. The
              operator can also switch either of them out of the screen
              altogether («Экран входа» → «Провайдеры» / «Поддержка»). */}
          {entry.showProviders && !layout.first && <ExternalAuthButtons className="mt-5" layout={layout.auth} />}

          {/* The capsule owns the operator's `entry.showSupport` switch itself
              (`guest-support-link.tsx`) — no second condition here, or the two
              screens disagree with the other three again. */}
          <GuestSupportLink className="mt-4 self-center" />
          {/* «Тарифы» — only when the operator shows them to guests. */}
          <GuestTariffsLink className="mt-2 self-center" />
        </motion.div>
        </div>

        {/* The other half of the pair. It renders nothing unless the operator
            chose «две панели» with a visual, and nothing below `lg` either. */}
        <EntryVisualPane entry={entry} />
      </main>
    </div>
  )
}

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Where the reset link of an account without a password went — see `/auth/login`. */
type PasswordNotSetDelivery = 'telegram' | 'email' | 'hourly_limit' | 'bot' | 'unavailable'

const PASSWORD_NOT_SET_COPY: Readonly<Record<PasswordNotSetDelivery, string>> = {
  telegram: 'auth.passwordNotSet.sentTelegram',
  email: 'auth.passwordNotSet.sentEmail',
  hourly_limit: 'auth.passwordNotSet.hourlyLimit',
  bot: 'auth.passwordNotSet.useBot',
  unavailable: 'auth.passwordNotSet.unavailable',
}

/** The sign-in refusal of an account that has no password yet, or `null` for any other. */
function readPasswordNotSet(data: unknown): PasswordNotSetDelivery | null {
  if (typeof data !== 'object' || data === null) return null
  const { code, delivery } = data as { code?: unknown; delivery?: unknown }
  if (code !== 'PASSWORD_NOT_SET' || typeof delivery !== 'string') return null
  return Object.hasOwn(PASSWORD_NOT_SET_COPY, delivery) ? (delivery as PasswordNotSetDelivery) : null
}

/** `t.me/<bot>?start=pwreset` — the bot sends the link and names the login. */
function botShortcut(botUsername: string | null | undefined): string | null {
  return typeof botUsername === 'string' && botUsername.length > 0
    ? `https://t.me/${botUsername.replace(/^@/, '')}?start=pwreset`
    : null
}

interface AxiosErrorLike {
  response?: {
    status: number
    headers?: Record<string, string>
    data?: {
      retryAfter?: number
      [key: string]: unknown
    }
  }
}

function isAxiosError(err: unknown): err is AxiosErrorLike {
  return (
    typeof err === 'object' &&
    err !== null &&
    'response' in err &&
    typeof (err as AxiosErrorLike).response?.status === 'number'
  )
}
