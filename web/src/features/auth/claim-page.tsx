import { SessionUnavailable } from '@/features/auth/session-unavailable'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { motion } from 'motion/react'
import { ShieldCheck, Eye, EyeOff, Loader2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { EntryBackground } from '@/components/ui/entry-background'
import { BrandLogo } from '@/components/ui/brand-logo'
import { SESSION_QUERY_KEY, useSession } from '@/hooks/use-session'
import { claimAccount, linkExistingAccount } from '@/lib/api-client'
import { hashPassword } from '@/lib/crypto'
import { nextDestinationQuery, readNextDestination } from '@/lib/next-destination'
import { readTelegramLaunchInitData } from '@/lib/telegram-launch-params'
import { SaveCredentialsScreen, type SavedCredentials } from './save-credentials'
import { validateLoginName, validateNewPassword } from './credential-rules'
import { MAIN_CONTENT_ID, SkipToContentLink } from '@/components/layout/skip-to-content-link'

// ── Validation ───────────────────────────────────────────────────────────────
//
// ONE policy for a new login and a new password, shared with registration and
// `/finish-setup` (`credential-rules.ts`) and taken from the panel: 3–64 of
// `A-Za-z0-9._-`, password 8–256. This screen used to stop at 32 characters and
// refuse a dot, i.e. it refused the very "longer / dot" logins the lenient
// validator below exists for.

const validateUsername = validateLoginName;
const validatePassword = validateNewPassword;

/**
 * Lenient validator for the "log in to an existing account" mode: the user
 * types an EXISTING login (which may be longer / contain dots from an earlier
 * claim), so we only require non-empty and a sane max length — the server is
 * the source of truth and returns a generic failure on mismatch.
 */
function validateLoginUsername(value: string): string | null {
  if (!value) return 'required'
  if (value.length > 64) return 'tooLong'
  return null
}

/**
 * ClaimPage — mandatory first-entry onboarding.
 *
 * A Telegram-first user (authenticated into a WebSession via the Mini App
 * bootstrap / magic-link) has a `User` but no `WebAccount`. Before reaching any
 * cabinet page they MUST set a login + password here, so they can also sign in
 * from a browser without Telegram. The gate (StealthLayout) keeps every other
 * protected route redirecting here until the claim succeeds; there is no skip.
 */
export default function ClaimPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { t } = useTranslation()
  const { session, isLoading, isAuthenticated, error: sessionError } = useSession()

  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [usernameError, setUsernameError] = useState<string | null>(null)
  const [passwordError, setPasswordError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)
  // "login" mode binds the current Telegram to an EXISTING web account; only
  // offered inside the Mini App, where a signed `initData` proves the Telegram
  // id. Plain-browser visitors (no initData) only get the create-credentials
  // flow.
  //
  // The payload comes off the URL, not out of the bridge. `initData` IS
  // `tgWebAppData`: Telegram puts it in the launch document's hash from the
  // first byte, and `readTelegramLaunchInitData()` also restores it from the
  // SDK's session mirror — which this page NEEDS, because every route into
  // `/claim` is a react-router `<Navigate>` from StealthLayout and that drops
  // the fragment.
  //
  // The bridge is the fallback, never the source. `window.Telegram` exists only
  // after ~100 KB has been fetched from telegram.org, and this product sells
  // VPN: the customer who most needs "I already have an account" is precisely
  // the one whose network blocks that host. Gating on the bridge hid this
  // control from exactly the people it exists for, leaving them to create a
  // SECOND account while their subscription sat on the first. `c087865` removed
  // this pattern from every other entry file; this one was missed.
  const launchInitData = useMemo(() => readTelegramLaunchInitData(), [])
  const initData = launchInitData ?? window.Telegram?.WebApp?.initData ?? ''
  const canLinkExisting = initData.length > 0
  const [mode, setMode] = useState<'claim' | 'login'>('claim')
  // The login + password just created, for «Сохраните данные для входа».
  // Component memory only; set only when a NEW password was chosen here.
  const [saved, setSaved] = useState<SavedCredentials | null>(null)

  // Where the user was actually going. StealthLayout forwards it here
  // (`/claim?next=%2Frenew`) because this gate stands between a Mini App
  // deep-link and its destination: a first-time Telegram user who taps
  // «Продлить» in the bot has no `WebAccount` yet, so the claim form is what
  // they meet. Finishing it on `/dashboard` spends the deep-link — the
  // notification that carried it is not coming again.
  const nextDestination = readNextDestination()

  // Ahead of the redirects below: the claim that just succeeded is exactly
  // what makes "already claimed" true, and the details must be seen first.
  if (saved !== null) {
    return (
      <SaveCredentialsScreen
        login={saved.login}
        password={saved.password}
        continueTo={nextDestination ?? '/dashboard'}
      />
    )
  }

  // No session → send back through the entry router (which routes to sign-in),
  // still carrying the destination so the bootstrap can restore it.
  if (sessionError) return <SessionUnavailable />
  if (!isLoading && !isAuthenticated) {
    navigate(`/bootstrap${nextDestinationQuery(nextDestination)}`, { replace: true })
    return null
  }

  // Already claimed → never show the form again (Property 4).
  if (!isLoading && session?.webAccount) {
    navigate(nextDestination ?? '/dashboard', { replace: true })
    return null
  }

  function handleUsernameChange(value: string) {
    setUsername(value)
    setServerError(null)
    setUsernameError(value ? (mode === 'login' ? validateLoginUsername(value) : validateUsername(value)) : null)
  }

  function handlePasswordChange(value: string) {
    setPassword(value)
    setServerError(null)
    // In login mode the password is an existing one — only require non-empty.
    setPasswordError(value ? (mode === 'login' ? null : validatePassword(value)) : null)
  }

  function switchMode(next: 'claim' | 'login') {
    setMode(next)
    setServerError(null)
    setUsernameError(null)
    setPasswordError(null)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const uError = mode === 'login' ? validateLoginUsername(username) : validateUsername(username)
    const pError = mode === 'login' ? (password ? null : 'required') : validatePassword(password)
    setUsernameError(uError)
    setPasswordError(pError)
    if (uError || pError) return

    setSubmitting(true)
    setServerError(null)
    try {
      const passwordHash = await hashPassword(password)
      if (mode === 'login') {
        // Bind this Telegram to the existing account and re-mint the session.
        // The password goes in the clear with its digest beside it: the panel
        // verifies the text, falls back to the digest for an account whose row
        // still holds `scrypt(sha256(password))`, and re-saves that row from
        // the text — so an account already upgraded still links here.
        await linkExistingAccount(initData, username, password, passwordHash)
      } else {
        await claimAccount(username, passwordHash)
      }
      // Refetch the session so StealthLayout sees the linked WebAccount and
      // lets the user through — to where they were going, not to /dashboard.
      await queryClient.invalidateQueries({ queryKey: SESSION_QUERY_KEY })
      if (mode === 'claim') {
        // A password was just CHOSEN: show it before going on. Linking an
        // existing account used a password the customer already has.
        setSaved({ login: username, password })
        return
      }
      navigate(nextDestination ?? '/dashboard', { replace: true })
    } catch (err: unknown) {
      setSubmitting(false)
      if (err && typeof err === 'object' && 'response' in err) {
        const axiosErr = err as { response?: { status?: number; data?: { message?: string; code?: string; retryAfter?: number } } }
        const status = axiosErr.response?.status
        const code = axiosErr.response?.data?.code
        if (mode === 'login') {
          // Typed refusals from the link-existing flow.
          if (status === 409 && code === 'NEEDS_ADMIN_MERGE') {
            setServerError(t('claim.linkExisting.errorNeedsMerge'))
          } else if (status === 409) {
            setServerError(t('claim.linkExisting.errorOtherTelegram'))
          } else if (status === 401) {
            setServerError(t('claim.linkExisting.errorInvalid'))
          } else if (status === 429) {
            const retryAfter = axiosErr.response?.data?.retryAfter
            const seconds = typeof retryAfter === 'number' && retryAfter > 0 ? retryAfter : 60
            setServerError(t('claim.errorRateLimit', { seconds }))
          } else if (status === 502 || status === 503) {
            setServerError(t('claim.errorServiceUnavailable'))
          } else {
            setServerError(t('claim.errorGeneric'))
          }
          return
        }
        if (status === 409) {
          setUsernameError('required') // surface near the field
          setServerError(t('claim.errorUsernameTaken'))
        } else if (status === 400) {
          setServerError(t('claim.errorGeneric'))
        } else if (status === 429) {
          const retryAfter = axiosErr.response?.data?.retryAfter
          const seconds = typeof retryAfter === 'number' && retryAfter > 0 ? retryAfter : 60
          setServerError(t('claim.errorRateLimit', { seconds }))
        } else if (status === 502 || status === 503) {
          setServerError(t('claim.errorServiceUnavailable'))
        } else {
          setServerError(t('claim.errorGeneric'))
        }
      } else {
        setServerError(t('claim.errorGeneric'))
      }
    }
  }

  if (isLoading) {
    return (
      <div className="flex h-dvh items-center justify-center bg-(--brand-bg-primary)">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-(--brand-ink) border-t-transparent" />
      </div>
    )
  }

  return (
    // Own scroll container: html/body/#root are `100dvh; overflow:hidden`, and
    // the iOS keyboard shrinks only the visual viewport — without an inner
    // scroller WebKit jerks the layout viewport to reveal the focused input.
    <div className="scroll-area entry-scroller relative h-dvh overflow-x-hidden bg-(--brand-bg-primary) px-4">
      <SkipToContentLink />
      <EntryBackground intensity="low" />

      <main id={MAIN_CONTENT_ID} tabIndex={-1} className="relative z-10 mx-auto flex min-h-full w-full max-w-sm flex-col justify-center py-8">
        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex flex-col items-center mb-8"
        >
          {/* `rounded-xl` was applied inside BrandLogo until the entry tile began
              supplying its own radius. It is spelled out here so this screen keeps
              the corners it always had — visible on an opaque square logo, and on
              nothing else. */}
          <BrandLogo className="mb-5 h-10 w-auto rounded-xl" />
          <div
            className="flex h-16 w-16 items-center justify-center rounded-2xl mb-4"
            style={{
              background: 'radial-gradient(circle, rgba(244,63,94,0.2) 0%, transparent 70%)',
              boxShadow: '0 0 40px rgba(244,63,94,0.3)',
            }}
          >
            <ShieldCheck className="h-8 w-8 text-(--brand-ink)" />
          </div>
          <h1 className="text-2xl font-bold text-[color:var(--brand-foreground)]">
            {t(mode === 'login' ? 'claim.linkExisting.title' : 'claim.title')}
          </h1>
          <p className="mt-2 text-center text-sm text-[color:var(--brand-muted-foreground)]">
            {t(mode === 'login' ? 'claim.linkExisting.subtitle' : 'claim.subtitle')}
          </p>
        </motion.div>

        {/* Opacity-only entrance: wraps glass (backdrop-filter) inputs — a
            y-slide re-blurs their backdrop every frame on WebKit. */}
        <motion.form
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.1 }}
          onSubmit={handleSubmit}
          className="space-y-4"
          noValidate
        >
          {/* Login field */}
          <div>
            <label htmlFor="claim-username" className="mb-1.5 block text-xs font-medium text-[color:var(--brand-muted-foreground)]">
              {t('claim.usernameLabel')}
            </label>
            <input
              id="claim-username"
              name="username"
              type="text"
              autoComplete="username"
              value={username}
              onChange={(e) => handleUsernameChange(e.target.value)}
              placeholder={t('claim.usernamePlaceholder')}
              disabled={submitting}
              className={`glass-input w-full rounded-xl px-4 py-3 text-sm ${
                usernameError
                  ? 'border-red-500/50 focus:border-red-500'
                  : 'border-[color:var(--color-border-soft)] focus:border-(--brand-ink)/50'
              }`}
              aria-invalid={!!usernameError}
              aria-describedby="claim-username-error"
            />
            <div id="claim-username-error" className="mt-1 min-h-5" aria-live="polite">
              {usernameError && (
                <span className="text-xs text-red-400">
                  {t(`claim.usernameError.${usernameError}`)}
                </span>
              )}
            </div>
          </div>

          {/* Password field */}
          <div>
            <label htmlFor="claim-password" className="mb-1.5 block text-xs font-medium text-[color:var(--brand-muted-foreground)]">
              {t('claim.passwordLabel')}
            </label>
            <div className="relative">
              <input
                id="claim-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => handlePasswordChange(e.target.value)}
                placeholder={t('claim.passwordPlaceholder')}
                disabled={submitting}
                className={`glass-input w-full rounded-xl px-4 py-3 pr-12 text-sm ${
                  passwordError
                    ? 'border-red-500/50 focus:border-red-500'
                    : 'border-[color:var(--color-border-soft)] focus:border-(--brand-ink)/50'
                }`}
                aria-invalid={!!passwordError}
                aria-describedby="claim-password-error"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[color:var(--brand-muted-foreground)] transition-colors hover:text-[color:var(--brand-foreground)]"
                aria-label={showPassword ? t('claim.hidePassword') : t('claim.showPassword')}
                tabIndex={-1}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <div id="claim-password-error" className="mt-1 min-h-5" aria-live="polite">
              {passwordError && (
                <span className="text-xs text-red-400">
                  {t(`claim.passwordError.${passwordError}`)}
                </span>
              )}
            </div>
          </div>

          {/* Server error */}
          {serverError && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-400"
              role="alert"
            >
              {serverError}
            </motion.div>
          )}

          {/* Submit */}
          <button
            type="submit"
            disabled={submitting || !!usernameError || !!passwordError || !username || !password}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-(--brand-primary) py-3.5 text-sm font-semibold text-(--brand-primary-fg) transition-all hover:brightness-110 disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98]"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                {t('claim.submitting')}
              </>
            ) : (
              t(mode === 'login' ? 'claim.linkExisting.submit' : 'claim.submit')
            )}
          </button>
        </motion.form>

        {/* Toggle between "create credentials" and "log into an existing account".
            Only shown inside the Mini App, where initData proves the Telegram id.
            In claim mode the prompt is deliberately eye-catching (brand-tinted
            pill + gentle breathing opacity) so returning users notice they can
            log into an existing account instead of creating a duplicate. */}
        {canLinkExisting && (
          <div className="mt-6 text-center">
            {mode === 'claim' ? (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.25 }}
                className="flex justify-center"
              >
                <motion.div
                  animate={{ opacity: [1, 0.6, 1] }}
                  transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
                  className="inline-flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1 rounded-full border border-(--brand-ink)/30 bg-(--brand-ink)/10 px-4 py-2 text-sm"
                >
                  <span className="text-[color:var(--brand-foreground)]">{t('claim.linkExisting.prompt')}</span>
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="font-bold text-(--brand-ink-text) underline decoration-2 underline-offset-2 transition-all hover:brightness-125 active:scale-95"
                  >
                    {t('claim.linkExisting.action')}
                  </button>
                </motion.div>
              </motion.div>
            ) : (
              <button
                type="button"
                onClick={() => switchMode('claim')}
                className="text-xs font-medium text-[color:var(--brand-muted-foreground)] transition-colors hover:text-(--brand-ink-text) hover:underline"
              >
                {t('claim.linkExisting.back')}
              </button>
            )}
          </div>
        )}
      </main>
    </div>
  )
}
