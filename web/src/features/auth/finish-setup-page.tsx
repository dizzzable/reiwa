import { SessionUnavailable } from '@/features/auth/session-unavailable'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { motion } from 'motion/react'
import { ShieldCheck, Eye, EyeOff, Loader2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { EntryBackground } from '@/components/ui/entry-background'
import { BrandLogo } from '@/components/ui/brand-logo'
import { SESSION_QUERY_KEY, useSession } from '@/hooks/use-session'
import { finishExternalSetup, signOut } from '@/lib/api-client'
import { hashPassword } from '@/lib/crypto'
import { nextDestinationQuery, readNextDestination } from '@/lib/next-destination'
import { SaveCredentialsScreen, type SavedCredentials } from './save-credentials'
import { validateLoginName, validateNewPassword } from './credential-rules'
import { MAIN_CONTENT_ID, SkipToContentLink } from '@/components/layout/skip-to-content-link'

// The same rules as registration and `/claim` (`credential-rules.ts`), which
// are the panel's: 3–64 characters of `A-Za-z0-9._-`, password 8–256.
const validateUsername = validateLoginName;
const validatePassword = validateNewPassword;

/**
 * FinishSetupPage — mandatory step after an external (social) registration.
 *
 * A user who signed up via Google/Yandex/Mail.ru/Telegram has a `User` + a
 * shell `WebAccount` (email attached, no login/password). Login + password stay
 * mandatory (so the Mini App entry works later without a merge), so this page
 * forces them to choose credentials before reaching any cabinet route. The
 * StealthLayout gate keeps every protected route redirecting here until done.
 */
export default function FinishSetupPage() {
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
  const [cancelling, setCancelling] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)
  // The login + password just chosen, for «Сохраните данные для входа».
  const [saved, setSaved] = useState<SavedCredentials | null>(null)

  // Where the user was going before this gate stopped them. StealthLayout
  // forwards it here (`/finish-setup?next=%2Frenew`); dropping it would land a
  // deep-linked user on /dashboard with the link already spent.
  const nextDestination = readNextDestination()

  // Ahead of the redirects below, which the finished setup itself satisfies.
  if (saved !== null) {
    return (
      <SaveCredentialsScreen
        login={saved.login}
        password={saved.password}
        continueTo={nextDestination ?? '/dashboard'}
      />
    )
  }

  // No session → back through the entry router, destination still attached.
  if (sessionError) return <SessionUnavailable />
  if (!isLoading && !isAuthenticated) {
    navigate(`/bootstrap${nextDestinationQuery(nextDestination)}`, { replace: true })
    return null
  }

  // Already has credentials → never show this again.
  if (!isLoading && session?.webAccount?.login) {
    navigate(nextDestination ?? '/dashboard', { replace: true })
    return null
  }

  // Escape hatch: a user who already has an account (e.g. a web-first account
  // whose Telegram isn't linked yet, so external-auth couldn't auto-match it)
  // must be able to bail out of the mandatory finish-setup instead of being
  // trapped. Destroy the shell session and return to the sign-in form so they
  // can log into their real account (and link Telegram later from Settings).
  async function handleCancel() {
    setCancelling(true)
    try {
      await signOut()
    } catch {
      // Idempotent logout — ignore; we navigate away regardless.
    }
    queryClient.clear()
    navigate('/sign-in', { replace: true })
  }

  function handleUsernameChange(value: string) {
    setUsername(value)
    setServerError(null)
    setUsernameError(value ? validateUsername(value) : null)
  }

  function handlePasswordChange(value: string) {
    setPassword(value)
    setServerError(null)
    setPasswordError(value ? validatePassword(value) : null)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const uError = validateUsername(username)
    const pError = validatePassword(password)
    setUsernameError(uError)
    setPasswordError(pError)
    if (uError || pError) return

    setSubmitting(true)
    setServerError(null)
    try {
      const passwordHash = await hashPassword(password)
      await finishExternalSetup({ username, passwordHash })
      await queryClient.invalidateQueries({ queryKey: SESSION_QUERY_KEY })
      setSaved({ login: username, password })
    } catch (err: unknown) {
      setSubmitting(false)
      if (err && typeof err === 'object' && 'response' in err) {
        const axiosErr = err as { response?: { status?: number; data?: { retryAfter?: number } } }
        const status = axiosErr.response?.status
        if (status === 409) {
          // Login already taken — almost always by the user's own existing
          // account. Guide them to sign in instead of a dead-end field error.
          setServerError(t('finishSetup.errorUsernameTaken'))
        } else if (status === 429) {
          const retryAfter = axiosErr.response?.data?.retryAfter
          const seconds = typeof retryAfter === 'number' && retryAfter > 0 ? retryAfter : 60
          setServerError(t('finishSetup.errorRateLimit', { seconds }))
        } else {
          setServerError(t('finishSetup.errorGeneric'))
        }
      } else {
        setServerError(t('finishSetup.errorGeneric'))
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
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-8 flex flex-col items-center"
        >
          {/* `rounded-xl` was applied inside BrandLogo until the entry tile began
              supplying its own radius. It is spelled out here so this screen keeps
              the corners it always had — visible on an opaque square logo, and on
              nothing else. */}
          <BrandLogo className="mb-5 h-10 w-auto rounded-xl" />
          <div
            className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl"
            style={{
              background: 'radial-gradient(circle, rgba(244,63,94,0.2) 0%, transparent 70%)',
              boxShadow: '0 0 40px rgba(244,63,94,0.3)',
            }}
          >
            <ShieldCheck className="h-8 w-8 text-(--brand-ink)" />
          </div>
          <h1 className="text-2xl font-bold text-[color:var(--brand-foreground)]">{t('finishSetup.title')}</h1>
          <p className="mt-2 text-center text-sm text-[color:var(--brand-muted-foreground)]">{t('finishSetup.subtitle')}</p>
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
          <div>
            <label htmlFor="finish-username" className="mb-1.5 block text-xs font-medium text-[color:var(--brand-muted-foreground)]">
              {t('finishSetup.usernameLabel')}
            </label>
            <input
              id="finish-username"
              name="username"
              type="text"
              autoComplete="username"
              value={username}
              onChange={(e) => handleUsernameChange(e.target.value)}
              placeholder={t('finishSetup.usernamePlaceholder')}
              disabled={submitting}
              className={`glass-input w-full rounded-xl px-4 py-3 text-sm ${
                usernameError ? 'border-red-500/50 focus:border-red-500' : 'border-[color:var(--color-border-soft)] focus:border-(--brand-ink)/50'
              }`}
              aria-invalid={!!usernameError}
            />
            <div className="mt-1 min-h-5" aria-live="polite">
              {usernameError && (
                <span className="text-xs text-red-400">{t(`finishSetup.usernameError.${usernameError}`)}</span>
              )}
            </div>
          </div>

          <div>
            <label htmlFor="finish-password" className="mb-1.5 block text-xs font-medium text-[color:var(--brand-muted-foreground)]">
              {t('finishSetup.passwordLabel')}
            </label>
            <div className="relative">
              <input
                id="finish-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={password}
                onChange={(e) => handlePasswordChange(e.target.value)}
                placeholder={t('finishSetup.passwordPlaceholder')}
                disabled={submitting}
                className={`glass-input w-full rounded-xl px-4 py-3 pr-12 text-sm ${
                  passwordError ? 'border-red-500/50 focus:border-red-500' : 'border-[color:var(--color-border-soft)] focus:border-(--brand-ink)/50'
                }`}
                aria-invalid={!!passwordError}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[color:var(--brand-muted-foreground)] transition-colors hover:text-[color:var(--brand-foreground)]"
                aria-label={showPassword ? t('finishSetup.hidePassword') : t('finishSetup.showPassword')}
                tabIndex={-1}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <div className="mt-1 min-h-5" aria-live="polite">
              {passwordError && (
                <span className="text-xs text-red-400">{t(`finishSetup.passwordError.${passwordError}`)}</span>
              )}
            </div>
          </div>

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

          <button
            type="submit"
            disabled={submitting || !!usernameError || !!passwordError || !username || !password}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-(--brand-primary) py-3.5 text-sm font-semibold text-(--brand-primary-fg) transition-all hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                {t('finishSetup.submitting')}
              </>
            ) : (
              t('finishSetup.submit')
            )}
          </button>

          {/* Escape hatch — sign out of the shell session and return to the
              sign-in form (for users who already have an account). */}
          <button
            type="button"
            onClick={handleCancel}
            disabled={submitting || cancelling}
            className="flex w-full items-center justify-center gap-2 py-2 text-sm text-[color:var(--brand-muted-foreground)] transition-colors hover:text-[color:var(--brand-foreground)] disabled:opacity-50"
          >
            {cancelling ? <Loader2 className="h-4 w-4 animate-spin" /> : t('finishSetup.haveAccount')}
          </button>
        </motion.form>
      </main>
    </div>
  )
}
