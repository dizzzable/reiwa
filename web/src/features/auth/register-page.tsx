import { useState, useEffect, useRef, useCallback } from 'react'
import { Link } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { motion } from 'motion/react'
import { Eye, EyeOff, Mail } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { EntryBackground } from '@/components/ui/entry-background'
import { EntryBrandTile } from '@/components/ui/entry-brand-tile'
import { PressPlate } from '@/components/ui/press-plate'
import { StadiumButton } from '@/components/ui/stadium-button'
import { SESSION_QUERY_KEY } from '@/hooks/use-session'
import { useBranding } from '@/lib/branding-provider'
import { registerUser, checkUsername, login } from '@/lib/api-client'
import { useAccessMode } from '@/lib/use-access-mode'
import { useLegalDocuments } from '@/lib/use-legal-documents'
import { LegalDocumentDialog } from '@/components/legal-document-dialog'
import type { LegalDocument } from '@/lib/api-client'
import { useEntryLayout } from './use-entry-layout'
import { EntryFormToggle } from './entry-form-toggle'
import { ExternalAuthButtons } from './external-auth-buttons'
import { EntryVisualPane } from './entry-visual'
import { SaveCredentialsScreen, type SavedCredentials } from './save-credentials'
import { GuestSupportLink } from '@/features/support/guest-support-link'
import { GuestTariffsLink } from '@/features/plans/guest-tariffs-link'
import { postAuthDestination, readNextDestination } from '@/lib/next-destination'
import { AccessModeBanner } from '@/components/access-mode-banner'
import { PolicyWaitNote } from '@/components/policy-wait-note'
import { DEFAULT_ENTRY_SETTINGS, ENTRY_DENSITY_CLASS, ENTRY_WIDTH_CLASS } from '@/lib/entry-settings'
import { entrySubtitle, entryTitle } from '@/lib/entry-copy'
import { validateLoginName, validateNewPassword } from './credential-rules'
import { cn } from '@/lib/utils'
import { MAIN_CONTENT_ID, SkipToContentLink } from '@/components/layout/skip-to-content-link'

// ── Validation ────────────────────────────────────────────────────────────────
//
// ONE policy for every screen that sets a login or a password
// (`credential-rules.ts`), and the same one the panel enforces: 3–64 characters
// of `A-Za-z0-9._-`, password 8–256. Before this the cabinet refused a dot and
// stopped at 32/128, so a login the panel accepts (and the claim screen itself
// calls "an earlier, longer login") could not be typed on registration, and a
// manager-generated password over 128 characters could not be set anywhere.

const validateUsername = validateLoginName;

// Deliberately plain: the panel has the final say on an address, and a stricter
// pattern here would only refuse addresses it accepts. It catches what is
// plainly not one — no "@", nothing after its dot, whitespace inside.
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function validateEmail(value: string): string | null {
  const address = value.trim()
  if (!address) return 'required'
  if (address.length > 254) return 'tooLong'
  if (!EMAIL_REGEX.test(address)) return 'invalid'
  return null
}

const validatePassword = validateNewPassword;

// ── SHA-256 Hashing ───────────────────────────────────────────────────────────

async function sha256(message: string): Promise<string> {
  const encoder = new TextEncoder()
  const data = encoder.encode(message)
  const hashBuffer = await crypto.subtle.digest('SHA-256', data)
  const hashArray = Array.from(new Uint8Array(hashBuffer))
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('')
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function RegisterPage() {
  const queryClient = useQueryClient()
  const { t } = useTranslation()
  const brandingContext = useBranding()
  const { branding } = brandingContext
  // Defensive, as on the sign-in screen: a partial branding context renders the
  // shipped composition instead of crashing on the first switch read.
  const layout = useEntryLayout('register', brandingContext.entry ?? DEFAULT_ENTRY_SETTINGS)
  const { entry } = layout
  const {
    registrationBlocked,
    restricted,
    inviteOnly,
    emailRegistration,
    isLoading: accessModeLoading,
  } = useAccessMode()
  // An unreadable policy, or a panel older than the switch, is the old form.
  const emailEnabled = emailRegistration === true

  // Form state
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)

  // Validation state
  const [usernameError, setUsernameError] = useState<string | null>(null)
  const [emailError, setEmailError] = useState<string | null>(null)
  const [passwordError, setPasswordError] = useState<string | null>(null)

  // INVITED mode: when the user did not arrive via an invite link they must
  // paste an invite code before the form is revealed.
  const [manualInviteCode, setManualInviteCode] = useState('')
  const [inviteAccepted, setInviteAccepted] = useState(false)
  const [inviteError, setInviteError] = useState<string | null>(null)

  // Referral code captured from the invite link (`/register?ref=<code>`).
  // Read once on mount so it survives input changes; passed to registration so
  // the new user is attributed to the inviter.
  const referralCodeRef = useRef<string | null>(null)
  // Classic UTM from the register landing URL — write-once registration snapshot.
  const utmRef = useRef<{
    source?: string
    medium?: string
    campaign?: string
    content?: string
    term?: string
    raw?: string
  } | null>(null)
  if (referralCodeRef.current === null) {
    try {
      const params = new URLSearchParams(window.location.search)
      const ref = params.get('ref')
      referralCodeRef.current = ref && ref.trim().length > 0 ? ref.trim().slice(0, 64) : ''
      const pick = (k: string) => {
        const v = params.get(k)
        return v && v.trim() ? v.trim().slice(0, 128) : undefined
      }
      const utm = {
        source: pick('utm_source'),
        medium: pick('utm_medium'),
        campaign: pick('utm_campaign'),
        content: pick('utm_content'),
        term: pick('utm_term'),
        raw: window.location.search ? window.location.search.slice(0, 512) : undefined,
      }
      utmRef.current =
        utm.source || utm.medium || utm.campaign || utm.content || utm.term ? utm : null
    } catch {
      referralCodeRef.current = ''
      utmRef.current = null
    }
  }

  // Username availability state
  const [usernameUnavailable, setUsernameUnavailable] = useState(false)
  const [checkingUsername, setCheckingUsername] = useState(false)
  // Track usernames that were ever reported as unavailable during this session
  const unavailableUsernamesRef = useRef<Set<string>>(new Set())

  // Registration availability is driven by the platform access mode
  // (`useAccessMode`) — the single source of truth. The server still enforces
  // the gate on submit via `requireMode('register')`, so the client only needs
  // the access-mode branches below (blocked banner / invite gate / form).

  // Submission state
  const [submitting, setSubmitting] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)
  // What was just registered, shown on «Сохраните данные для входа» before the
  // cabinet opens. Component memory only.
  const [saved, setSaved] = useState<{ credentials: SavedCredentials; next: string } | null>(null)

  // Legal consent. `failed` is NOT the same as "no documents": an outage
  // leaves the list empty, and treating that as "nothing to accept" would let
  // the form submit a registration the panel then refuses for missing consent
  // — a rejection with no visible cause. So a failure blocks the button and
  // says why, rather than quietly dropping the requirement.
  const legalDocuments = useLegalDocuments()
  const [acceptedDocuments, setAcceptedDocuments] = useState<Array<LegalDocument['key']>>([])
  const [openDocument, setOpenDocument] = useState<LegalDocument | null>(null)
  const allDocumentsAccepted =
    !legalDocuments.failed &&
    !legalDocuments.isLoading &&
    legalDocuments.documents.every((document) => acceptedDocuments.includes(document.key))

  // Debounce timer for username check
  const usernameCheckTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // ── Check registration toggle status ──────────────────────────────────────

  // ── Username availability check ───────────────────────────────────────────

  const checkUsernameAvailability = useCallback(async (name: string) => {
    // Only check if username passes format validation
    if (validateUsername(name) !== null) return

    // If this username was ever reported unavailable, keep it marked
    if (unavailableUsernamesRef.current.has(name)) {
      setUsernameUnavailable(true)
      return
    }

    setCheckingUsername(true)
    try {
      const response = await checkUsername(name)
      if (response.available) {
        setUsernameUnavailable(false)
      } else {
        setUsernameUnavailable(true)
        unavailableUsernamesRef.current.add(name)
      }
    } catch {
      // Probe failed — don't block the user; the real submit is the
      // source of truth and will surface a 409 if the name is taken.
      setUsernameUnavailable(false)
    } finally {
      setCheckingUsername(false)
    }
  }, [])

  useEffect(() => {
    if (usernameCheckTimerRef.current) {
      clearTimeout(usernameCheckTimerRef.current)
    }

    if (!username || validateUsername(username) !== null) {
      setUsernameUnavailable(false)
      setCheckingUsername(false)
      return
    }

    // Check if already known unavailable
    if (unavailableUsernamesRef.current.has(username)) {
      setUsernameUnavailable(true)
      return
    }

    // Debounce the availability check
    usernameCheckTimerRef.current = setTimeout(() => {
      void checkUsernameAvailability(username)
    }, 500)

    return () => {
      if (usernameCheckTimerRef.current) {
        clearTimeout(usernameCheckTimerRef.current)
      }
    }
  }, [username, checkUsernameAvailability])

  // ── Form handlers ─────────────────────────────────────────────────────────

  function handleUsernameChange(value: string) {
    setUsername(value)
    setServerError(null)
    const error = validateUsername(value)
    setUsernameError(value ? error : null)
  }

  function handleEmailChange(value: string) {
    setEmail(value)
    setServerError(null)
    const error = validateEmail(value)
    setEmailError(value ? error : null)
  }

  function handlePasswordChange(value: string) {
    setPassword(value)
    setServerError(null)
    const error = validatePassword(value)
    setPasswordError(value ? error : null)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()

    // Validate all fields
    const uError = validateUsername(username)
    const eError = emailEnabled ? validateEmail(email) : null
    const pError = validatePassword(password)
    setUsernameError(uError)
    setEmailError(eError)
    setPasswordError(pError)

    if (uError || eError || pError) return

    // Block if username was ever reported as unavailable
    if (unavailableUsernamesRef.current.has(username)) {
      setUsernameUnavailable(true)
      return
    }

    setSubmitting(true)
    setServerError(null)

    try {
      // SHA-256 hash the password before sending
      const passwordHash = await sha256(password)

      // Submit registration
      const effectiveReferral =
        (referralCodeRef.current || manualInviteCode.trim()) || undefined
      const result = await registerUser(
        username,
        passwordHash,
        false,
        effectiveReferral,
        utmRef.current ?? undefined,
        acceptedDocuments,
        emailEnabled ? email.trim() : undefined,
      )

      // Registration succeeded — backend confirmed both Web_Account and User creation
      // Now attempt automatic sign-in
      let next = '/dashboard'
      try {
        // The password goes in the clear with its digest beside it, exactly as
        // on the sign-in page: the panel verifies the text and re-saves the row
        // in the plain-text shape (this account was just created in the old one).
        const loginResult = await login({ username, password, passwordHash })
        // Sign-in succeeded — refresh the session; the cabinet opens after the
        // save-your-details screen.
        queryClient.invalidateQueries({ queryKey: SESSION_QUERY_KEY })
        // Where the visitor was going — a tariff picked on `/tariffs` rides as
        // `?next=/plans?plan=…` — by the rule the sign-in page follows.
        next = postAuthDestination(loginResult.redirectUrl, readNextDestination())
      } catch {
        // Auto sign-in failed after successful registration. The account
        // exists, so the details are still worth saving; the cabinet's own
        // gate sends them to sign in afterwards.
      }
      setSaved({ credentials: { login: username, password }, next })
    } catch (err: unknown) {
      // Registration failed — prevent redirection, show error, remain on form
      setSubmitting(false)

      if (err && typeof err === 'object' && 'response' in err) {
        const axiosErr = err as { response?: { status?: number; data?: { code?: string; message?: string; retryAfter?: number } } }
        const status = axiosErr.response?.status
        const code = axiosErr.response?.data?.code

        if (status === 409 || code === 'USERNAME_TAKEN' || code === 'EMAIL_TAKEN') {
          if (emailEnabled) {
            // The refusal names no field: it can be the login or the address.
            // Nothing is marked taken, so the visitor can correct either one
            // and send the form again.
            setServerError(t('register.errorAccountTaken'))
          } else {
            setUsernameUnavailable(true)
            unavailableUsernamesRef.current.add(username)
            setServerError(t('register.errorUsernameTaken'))
          }
        } else if (code === 'LEGAL_CONSENT_REQUIRED') {
          // The operator switched a document on while this form was open. The
          // hook does not poll, so the checkbox for it was never rendered and
          // the visitor could not have ticked it. Refetch so it appears, and
          // say what to do — "registration is disabled" would be a lie here.
          void queryClient.invalidateQueries({ queryKey: ['legal-documents'] })
          setServerError(t('register.legal.required'))
        } else if (status === 403) {
          setServerError(t('register.errorDisabled'))
        } else if (status === 429) {
          const retryAfter = axiosErr.response?.data?.retryAfter
          const seconds = typeof retryAfter === 'number' && retryAfter > 0 ? retryAfter : 60
          setServerError(t('register.errorRateLimit', { seconds }))
        } else if (status === 502 || status === 503) {
          setServerError(t('register.errorServiceUnavailable'))
        } else {
          setServerError(axiosErr.response?.data?.message || t('common.errorGeneric'))
        }
      } else {
        setServerError(t('common.errorGeneric'))
      }
    }
  }

  // ── Render ────────────────────────────────────────────────────────────────

  // INVITED: a referral link (`?ref=`) satisfies the gate; otherwise the user
  // must paste a code first. REG_BLOCKED / RESTRICTED block registration
  // entirely regardless of the legacy global toggle.
  const hasInviteLink = !!referralCodeRef.current
  const blockedByMode = registrationBlocked || restricted
  const needsInviteCode = inviteOnly && !hasInviteLink && !inviteAccepted

  function handleInviteSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!manualInviteCode.trim()) {
      setInviteError(t('accessMode.invite.codeRequired'))
      return
    }
    setInviteError(null)
    setInviteAccepted(true)
  }

  const canFold = layout.fold && !blockedByMode && !needsInviteCode && !serverError && !submitting
  const folded = canFold && !layout.expanded

  if (saved !== null) {
    return (
      <SaveCredentialsScreen
        login={saved.credentials.login}
        password={saved.credentials.password}
        continueTo={saved.next}
      />
    )
  }

  // Loading state
  if (accessModeLoading) {
    return (
      <div className="flex h-dvh flex-col items-center justify-center gap-4 bg-(--brand-bg-primary)">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-(--brand-ink) border-t-transparent" />
        {/* A wait that goes on says why; the form still waits for the policy. */}
        <PolicyWaitNote />
      </div>
    )
  }

  return (
    // Own scroll container: html/body/#root are `100dvh; overflow:hidden`, and
    // the iOS keyboard shrinks only the visual viewport — without an inner
    // scroller WebKit jerks the layout viewport to reveal the focused input.
    // (This form is also the tallest auth screen; before, overflow-hidden
    // simply clipped it on short viewports.)
    <div className="scroll-area entry-scroller relative h-dvh overflow-x-hidden bg-(--brand-bg-primary) px-4">
      <SkipToContentLink />
      <EntryBackground intensity="low" />

      <main
        id={MAIN_CONTENT_ID}
        tabIndex={-1}
        className={cn(
          'relative z-10 mx-auto flex min-h-full w-full flex-col justify-center py-8',
          // «Две панели», as on /sign-in: one row from `lg` up, the classic
          // centred column below it, and no visual pane on a phone.
          entry.format === 'split' && 'lg:mx-0 lg:max-w-none lg:flex-row lg:items-stretch lg:justify-start lg:py-0',
        )}
      >
        <div
          className={cn(
            'flex w-full flex-col justify-center',
            ENTRY_DENSITY_CLASS[entry.density].column,
            entry.format === 'split'
              ? ['lg:w-1/2 lg:max-w-none lg:px-14', entry.side === 'right' && 'lg:order-2']
              : ENTRY_WIDTH_CLASS[entry.width],
          )}
        >
        {/* The mark above the sheet, exactly as on /sign-in: the operator's
            logo (or the Reiwa mark) with a light traced from its own silhouette
            — not a "+" glyph inside a glowing square. The tile fades itself in,
            and the mark carries a drop-shadow glow, so it is never moved
            geometrically (same rule as every entry screen). The branding
            section can take it off the screen. */}
        {entry.showLogo && (
          <div className="mb-4 flex justify-center">
            <EntryBrandTile />
          </div>
        )}

        {/* Same glass sheet as /sign-in: the title and the whole form live on
            one piece of glass over the background; `sheet: 'none'` drops the
            glass and keeps the paddings. Opacity-only entrance — the glass
            inputs inside carry backdrop-filter, and a y-slide re-blurs their
            backdrop every frame on WebKit. */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.08 }}
          className={cn(
            'w-full',
            entry.format === 'split' && ENTRY_WIDTH_CLASS[entry.width],
            ENTRY_DENSITY_CLASS[entry.density].sheet,
            entry.sheet === 'glass' && 'entry-panel',
          )}
          // The planet beside the form stands level with this card (`entry-visual.tsx`).
          data-entry-card
          data-sdk-entry={layout.skin ? '' : undefined}
          style={layout.skin}
        >
          <div className="mb-5 text-center">
            {/* The operator's own heading and line, exactly as on /sign-in: the
                panel's «Экран входа» promises its texts on the sign-in AND the
                registration screen, and this one used to ignore both. */}
            <h1 className="text-2xl font-bold text-[color:var(--brand-foreground)]">
              {layout.title ?? entryTitle(entry, t('register.title'))}
            </h1>
            {entry.showSubtitle && (
              <p className="mt-1 text-sm text-[color:var(--brand-muted-foreground)]">
                {layout.subtitle ?? entrySubtitle(entry, t('register.subtitle'))}
              </p>
            )}
          </div>

          {entry.showProviders && layout.first && (
            <ExternalAuthButtons className="mt-5" layout={layout.auth} onLinks={layout.setLinks} compact={!folded} />
          )}
          {canFold && <EntryFormToggle register expanded={!folded} toggle={() => layout.setExpanded(folded)} />}

          {/* Mode-aware body: blocked banner / invite gate / registration form */}
        {blockedByMode ? (
          <AccessModeBanner modes={['REG_BLOCKED', 'RESTRICTED']} />
        ) : needsInviteCode ? (
          // Opacity-only entrance: wraps a glass (backdrop-filter) input —
          // a y-slide re-blurs its backdrop every frame on WebKit.
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="space-y-4"
          >
            <AccessModeBanner modes={['INVITED']} />
            <form onSubmit={handleInviteSubmit} className="space-y-3" noValidate>
              <div>
                <label
                  htmlFor="invite-code"
                  className="mb-1.5 block text-xs font-medium text-[color:var(--brand-muted-foreground)]"
                >
                  {t('accessMode.invite.codeLabel')}
                </label>
                <input
                  id="invite-code"
                  type="text"
                  value={manualInviteCode}
                  onChange={(e) => {
                    setManualInviteCode(e.target.value)
                    setInviteError(null)
                  }}
                  placeholder={t('accessMode.invite.codePlaceholder')}
                  className={`glass-input w-full rounded-xl px-4 py-3 text-sm ${
                    inviteError
                      ? 'border-red-500/50 focus:border-red-500'
                      : 'border-[color:var(--color-border-soft)] focus:border-(--brand-ink)/50'
                  }`}
                  aria-invalid={!!inviteError}
                  aria-describedby="invite-error"
                />
                <div id="invite-error" className="mt-1 min-h-[1.25rem]" aria-live="polite">
                  {inviteError && <span className="text-xs text-red-400">{inviteError}</span>}
                </div>
              </div>
              <button
                type="submit"
                disabled={!manualInviteCode.trim()}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-(--brand-primary) py-3.5 text-sm font-semibold text-(--brand-primary-fg) transition-all hover:brightness-110 disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98]"
              >
                <Mail className="h-4 w-4" />
                {t('common.confirm')}
              </button>
            </form>
          </motion.div>
        ) : (
          // Opacity-only entrance: wraps glass (backdrop-filter) inputs — a
          // y-slide re-blurs their backdrop every frame on WebKit.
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
            transition={{ delay: 0.1 }}
            onSubmit={handleSubmit}
            className="space-y-4"
            noValidate
          >
            {/* INVITED with a satisfied gate — remind which code is in use. */}
            {inviteOnly && (
              <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 px-4 py-2.5 text-xs text-amber-200/90">
                {t('accessMode.banner.INVITED.body')}
              </div>
            )}
            {/* E-mail — asked beside the login only with the panel's
                `emailRegistration` switch. Both are required then: the address
                is a second way in, the login is what the account is named by. */}
            {emailEnabled && (
              <div>
                <label htmlFor="register-email" className="mb-1.5 block text-xs font-medium text-[color:var(--brand-muted-foreground)]">
                  {t('register.emailLabel')}
                </label>
                <input
                  id="register-email"
                  name="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => handleEmailChange(e.target.value)}
                  placeholder={t('register.emailPlaceholder')}
                  disabled={submitting}
                  className={`glass-input w-full rounded-xl px-4 py-3 text-sm ${
                    emailError
                      ? 'border-red-500/50 focus:border-red-500'
                      : 'border-[color:var(--color-border-soft)] focus:border-(--brand-ink)/50'
                  }`}
                  aria-invalid={!!emailError}
                  aria-describedby="email-error"
                />
                <div id="email-error" className="mt-1 min-h-[1.25rem]" aria-live="polite">
                  {emailError ? (
                    <span className="text-xs text-red-400">
                      {t(`register.emailError.${emailError}`)}
                    </span>
                  ) : (
                    <span className="text-xs text-[color:var(--brand-muted-foreground)]">
                      {t('register.emailHint')}
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Username field */}
            <div>
              <label htmlFor="register-username" className="mb-1.5 block text-xs font-medium text-[color:var(--brand-muted-foreground)]">
                {t('register.usernameLabel')}
              </label>
              <input
                id="register-username"
                name="username"
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => handleUsernameChange(e.target.value)}
                placeholder={t('register.usernamePlaceholder')}
                disabled={submitting}
                className={`glass-input w-full rounded-xl px-4 py-3 text-sm ${
                  usernameError || usernameUnavailable
                    ? 'border-red-500/50 focus:border-red-500'
                    : 'border-[color:var(--color-border-soft)] focus:border-(--brand-ink)/50'
                }`}
                aria-invalid={!!(usernameError || usernameUnavailable)}
                aria-describedby="username-error"
              />
              <div id="username-error" className="mt-1 min-h-[1.25rem]" aria-live="polite">
                {checkingUsername && (
                  <span className="text-xs text-[color:var(--brand-muted-foreground)]">{t('register.checkingUsername')}</span>
                )}
                {!checkingUsername && usernameUnavailable && (
                  <span className="text-xs text-red-400">{t('register.errorUsernameTaken')}</span>
                )}
                {!checkingUsername && !usernameUnavailable && usernameError && (
                  <span className="text-xs text-red-400">
                    {t(`register.usernameError.${usernameError}`)}
                  </span>
                )}
              </div>
            </div>

            {/* Password field */}
            <div>
              <label htmlFor="register-password" className="mb-1.5 block text-xs font-medium text-[color:var(--brand-muted-foreground)]">
                {t('register.passwordLabel')}
              </label>
              <div className="relative">
                <input
                  id="register-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => handlePasswordChange(e.target.value)}
                  placeholder={t('register.passwordPlaceholder')}
                  disabled={submitting}
                  className={`glass-input w-full rounded-xl px-4 py-3 pr-12 text-sm ${
                    passwordError
                      ? 'border-red-500/50 focus:border-red-500'
                      : 'border-[color:var(--color-border-soft)] focus:border-(--brand-ink)/50'
                  }`}
                  aria-invalid={!!passwordError}
                  aria-describedby="password-error"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[color:var(--brand-muted-foreground)] transition-colors hover:text-[color:var(--brand-foreground)]"
                  aria-label={showPassword ? t('register.hidePassword') : t('register.showPassword')}
                  tabIndex={-1}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <div id="password-error" className="mt-1 min-h-[1.25rem]" aria-live="polite">
                {passwordError && (
                  <span className="text-xs text-red-400">
                    {t(`register.passwordError.${passwordError}`)}
                  </span>
                )}
              </div>
            </div>


            {/* Legal consent.
                Rendered only for documents the operator switched on, and the
                submit button below stays disabled until every one is ticked.
                The panel repeats this check — the form can be bypassed by
                posting to the endpoint directly — so this is the courteous
                layer, not the enforcing one. */}
            {legalDocuments.failed ? (
              <div
                className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-400"
                role="alert"
              >
                <p>{t('register.legal.unavailable')}</p>
                <button
                  type="button"
                  className="mt-2 underline underline-offset-2"
                  onClick={() => legalDocuments.retry()}
                >
                  {t('register.legal.retry')}
                </button>
              </div>
            ) : (
              legalDocuments.documents.length > 0 && (
                <div className="space-y-2">
                  {legalDocuments.documents.map((document) => (
                    <label
                      key={document.key}
                      className="flex cursor-pointer items-start gap-2.5 text-xs text-(--tg-hint)"
                    >
                      <input
                        type="checkbox"
                        className="mt-0.5 h-4 w-4 shrink-0 accent-(--brand-ink)"
                        checked={acceptedDocuments.includes(document.key)}
                        onChange={(event) =>
                          setAcceptedDocuments((prev) =>
                            event.target.checked
                              ? [...prev, document.key]
                              : prev.filter((key) => key !== document.key),
                          )
                        }
                      />
                      <span>
                        {t('register.legal.accept')}{' '}
                        <button
                          type="button"
                          className="underline underline-offset-2 hover:text-(--brand-ink-text)"
                          onClick={() => setOpenDocument(document)}
                        >
                          {document.title}
                        </button>
                      </span>
                    </label>
                  ))}
                </div>
              )
            )}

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

            {/* Submit button — the same press + holographic watermark as the
                sign-in CTA, so the two auth screens behave alike. «Загрузка»
                keeps the button disabled and swaps the caption for the pill's
                own spinner. */}
            <PressPlate className="w-full">
              <StadiumButton
                type="submit"
                variant="primary"
                size="lg"
                fullWidth
                loading={submitting}
                disabled={
                  submitting ||
                  !!usernameError ||
                  !!passwordError ||
                  usernameUnavailable ||
                  !username ||
                  !password ||
                  (emailEnabled && (!email.trim() || !!emailError)) ||
                  !allDocumentsAccepted
                }
                watermark={branding.brandName}
              >
                {t('register.submit')}
              </StadiumButton>
            </PressPlate>
          </motion.form>
          </div></div>
        )}

          {/* ONE TILE, as on sign-in (owner, 04.12.2026): the providers, the way
              back to sign-in and the way out live on the same sheet as the form.
              Each block carries its own top margin because it renders NOTHING
              when its feature is off — a wrapper's margin would then leave a gap
              where the operator has no providers or no guest chat. The branding
              section can switch either of them out of the screens entirely. */}
          {entry.showProviders && !layout.first && <ExternalAuthButtons className="mt-5" layout={layout.auth} />}

          <div className="mt-5 flex flex-col items-center gap-3 text-center">
            <p className="text-sm text-[color:var(--brand-muted-foreground)]">
              {t('register.hasAccount')}{' '}
              <Link to="/sign-in" className="text-(--brand-ink-text) hover:text-(--brand-ink-text) transition-colors">
                {t('register.signIn')}
              </Link>
            </p>
            {/* The capsule owns the operator's `entry.showSupport` switch. */}
            <GuestSupportLink />
            {/* «Тарифы» — only when the operator shows them to guests. */}
            <GuestTariffsLink />
          </div>
        </motion.div>

        {/* Reader for the document behind a consent checkbox. Mounted outside the
            form so opening it never submits anything. */}
        <LegalDocumentDialog document={openDocument} onClose={() => setOpenDocument(null)} />
        </div>

        {/* The other half of the pair — nothing unless the operator chose it. */}
        <EntryVisualPane entry={entry} />
      </main>
    </div>
  )
}
