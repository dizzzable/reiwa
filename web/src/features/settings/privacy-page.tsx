/**
 * PrivacyPage
 * ───────────
 * Security & account linking settings:
 *   - Change password
 *   - Link Telegram account (mints a one-time code submitted to the bot)
 *   - Link Email (issues a 6-digit code, then verifies it)
 *
 * Link status is read from the session payload (`telegramId`,
 * `webAccount.emailVerifiedAt`) so each row reflects whether the
 * channel is already attached.
 */

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useSearchParams } from "react-router";
import { Check, Copy, FileText, Key, KeyRound, LogOut, Mail, Send } from "lucide-react";
import { BackButton } from "@/components/ui/back-button";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import {
  changePasswordAuth,
  initiateEmailLink,
  initiateTelegramLink,
  verifyEmailLink,
} from "@/lib/api-client";
import { useSession, SESSION_QUERY_KEY } from "@/hooks/use-session";
import { useBranding } from "@/lib/branding-provider";
import { leaveForSignIn } from "@/lib/api-client/transport";
import { sanitizeNextDestination } from "@/lib/next-destination";
import { resolvePrivacyDeepLink } from "@/lib/privacy-deep-link";
import { readSessionCheckRefusal } from "@/lib/session-check";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { LegalDocumentDialog } from "@/components/legal-document-dialog";
import { useLegalDocuments } from "@/lib/use-legal-documents";
import type { LegalDocument } from "@/lib/api-client";
import { signOutOtherDevices } from "@/features/auth/account-security-api";
import { SaveCredentialsScreen, type SavedCredentials } from "@/features/auth/save-credentials";
import { SetLoginPasswordForm } from "./set-login-password-form";

export default function PrivacyPage() {
  const { t } = useTranslation();
  const { session } = useSession();
  const { emailEnabled, isLoading: brandingLoading } = useBranding();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const [activeSheet, setActiveSheet] = useState<
    "password" | "loginPassword" | "telegram" | "email" | "signOutEverywhere" | null
  >(null);
  // The login and password the customer just chose here, for «Сохраните данные
  // для входа». Component memory only, and gone once they press «Продолжить».
  const [savedCredentials, setSavedCredentials] = useState<SavedCredentials | null>(null);

  // `?next=` — set by «Сохраните данные для входа» when the customer detours
  // here to link Telegram or e-mail on the way to somewhere else (a deep link
  // such as `/renew`). «Продолжить» takes them on; without it the detour would
  // strand them in settings with the destination lost.
  const continueTo = sanitizeNextDestination(searchParams.get("next"));

  // The documents an operator published. Listed here so a user can read what
  // they accepted at sign-up at any time — the consent screen is a moment, the
  // documents are permanent.
  const legalDocuments = useLegalDocuments();
  const [openDocument, setOpenDocument] = useState<LegalDocument | null>(null);

  const telegramLinked = Boolean(session?.telegramId);
  const emailVerified = Boolean(session?.webAccount?.emailVerifiedAt);
  // A customer who came in through the bot or the Mini App has no login: no web
  // account at all, or the shell linking an e-mail made. They have no password
  // to change either, so for them the entry below sets a first login and
  // password instead.
  const hasLogin = Boolean(session?.webAccount?.login);

  // Deep-link: `?link=telegram|email` (from the quests dialog and the trial
  // CTA) opens that linking form straight away, so a button that says
  // "Привязать" lands on the actual form instead of a menu the user still has
  // to read. Cleared once consumed so closing the sheet, a back-nav or a
  // refresh doesn't re-open it. Decision lives in `resolvePrivacyDeepLink`.
  const deepLinkTarget = searchParams.get("link");
  const link = resolvePrivacyDeepLink(deepLinkTarget, { emailEnabled, brandingLoading });
  const [missedEmail, setMissedEmail] = useState(false);
  const [handledLink, setHandledLink] = useState<string | null>(null);
  const readyLink = link.consumed ? deepLinkTarget : null;
  if (readyLink !== handledLink) {
    setHandledLink(readyLink);
    if (readyLink) setMissedEmail(readyLink === "email" && !emailEnabled);
    if (link.open !== null) setActiveSheet(link.open);
  }
  useEffect(() => {
    if (!readyLink) return;
    const next = new URLSearchParams(searchParams);
    next.delete("link");
    setSearchParams(next, { replace: true });
  }, [readyLink, searchParams, setSearchParams]);

  // A login and password were just chosen: show them before anything else, as
  // every other place that sets one does. «Продолжить» goes on to where the
  // customer was heading, else back here.
  if (savedCredentials !== null) {
    return (
      <SaveCredentialsScreen
        login={savedCredentials.login}
        password={savedCredentials.password}
        continueTo={continueTo ?? "/settings/privacy"}
      />
    );
  }

  return (
    <div className="min-h-full pb-6">
      {/* Header */}
      <div className="flex items-center gap-3 px-5 pt-6 pb-4">
        <BackButton fallback="/settings" label={t("common.back")} />
        <h1 className="text-lg font-semibold">{t("settings.privacy")}</h1>
      </div>

      {/* Menu items */}
      <div className="mx-5 space-y-1.5">
        {missedEmail && !emailEnabled && (
          <p role="status" className="rounded-(--radius-card) bg-(--color-surface-high) px-4 py-3 text-sm text-(--brand-foreground)">
            {t("settings.emailUnavailable")}
          </p>
        )}
        {hasLogin ? (
          <PrivacyItem
            icon={<Key className="h-5 w-5" />}
            iconBg="bg-amber-500/10 text-amber-400"
            label={t("privacy.changePassword")}
            sublabel={t("privacy.changePasswordSub")}
            onClick={() => setActiveSheet("password")}
          />
        ) : (
          <PrivacyItem
            icon={<KeyRound className="h-5 w-5" />}
            iconBg="bg-amber-500/10 text-amber-400"
            label={t("privacy.loginPassword")}
            sublabel={t("privacy.loginPasswordSub")}
            onClick={() => setActiveSheet("loginPassword")}
          />
        )}
        <PrivacyItem
          icon={<Send className="h-5 w-5" />}
          iconBg="bg-blue-500/10 text-blue-400"
          label={t("privacy.linkTelegram")}
          sublabel={telegramLinked ? t("privacy.linkedStatus") : t("privacy.linkTelegramSub")}
          linked={telegramLinked}
          onClick={() => setActiveSheet("telegram")}
        />
        {/* An outage empties the list, and an empty list is indistinguishable
            from "the operator published nothing" — so say which it is. The
            public /legal page does the same. */}
        {legalDocuments.failed && (
          <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-400">
            {t("register.legal.unavailable")}
          </p>
        )}
        {legalDocuments.documents.map((document) => (
          <PrivacyItem
            key={document.key}
            icon={<FileText className="h-5 w-5" />}
            iconBg="bg-slate-500/10 text-slate-400"
            label={document.title}
            sublabel={t("privacy.legalDocumentsSub")}
            onClick={() => setOpenDocument(document)}
          />
        ))}
        {emailEnabled && (
          <PrivacyItem
            icon={<Mail className="h-5 w-5" />}
            iconBg="bg-emerald-500/10 text-emerald-400"
            label={t("privacy.linkEmail")}
            sublabel={
              emailVerified
                ? `${session?.webAccount?.email ?? ""} · ${t("privacy.verifiedStatus")}`
                : t("privacy.linkEmailSub")
            }
            linked={emailVerified}
            onClick={() => setActiveSheet("email")}
          />
        )}
        {/* Only an account with a web account row has a place for the panel to
            keep the moment; a Telegram-only customer who never linked an e-mail
            has none. (The row may be a shell without a login: it keeps the
            moment all the same.) */}
        {session?.webAccount && (
          <PrivacyItem
            icon={<LogOut className="h-5 w-5" />}
            iconBg="bg-red-500/10 text-red-400"
            label={t("signOutEverywhere.label")}
            sublabel={t("signOutEverywhere.sub")}
            onClick={() => setActiveSheet("signOutEverywhere")}
          />
        )}
      </div>

      {continueTo !== null && (
        <div className="mx-5 mt-6">
          <Button
            type="button"
            className="w-full"
            onClick={() => navigate(continueTo, { replace: true })}
            data-testid="privacy-continue"
          >
            {t("auth.saveCredentials.continue")}
          </Button>
        </div>
      )}

      <LegalDocumentDialog document={openDocument} onClose={() => setOpenDocument(null)} />

      {/* «Выйти на всех устройствах» — asked once more, because it cannot be undone */}
      <Dialog
        open={activeSheet === "signOutEverywhere"}
        onOpenChange={(open) => !open && setActiveSheet(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("signOutEverywhere.title")}</DialogTitle>
          </DialogHeader>
          <SignOutEverywhereForm onDone={() => setActiveSheet(null)} />
        </DialogContent>
      </Dialog>

      {/* Change Password Dialog */}
      <Dialog open={activeSheet === "password"} onOpenChange={(open) => !open && setActiveSheet(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("privacy.changePassword")}</DialogTitle>
          </DialogHeader>
          <ChangePasswordForm
            login={session?.webAccount?.login ?? ""}
            onSuccess={() => setActiveSheet(null)}
          />
        </DialogContent>
      </Dialog>

      {/* First login and password — the permanent entry for a customer who has none */}
      {!hasLogin && (
        <Dialog
          open={activeSheet === "loginPassword"}
          onOpenChange={(open) => !open && setActiveSheet(null)}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("privacy.loginPassword")}</DialogTitle>
            </DialogHeader>
            <SetLoginPasswordForm
              onSaved={(credentials) => {
                setActiveSheet(null);
                setSavedCredentials(credentials);
              }}
            />
          </DialogContent>
        </Dialog>
      )}

      {/* Link Telegram Dialog */}
      <Dialog open={activeSheet === "telegram"} onOpenChange={(open) => !open && setActiveSheet(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("privacy.linkTelegram")}</DialogTitle>
          </DialogHeader>
          <LinkTelegramForm linked={telegramLinked} />
        </DialogContent>
      </Dialog>

      {/* Link Email Dialog */}
      {emailEnabled && (
        <Dialog open={activeSheet === "email"} onOpenChange={(open) => !open && setActiveSheet(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("privacy.linkEmail")}</DialogTitle>
            </DialogHeader>
            <LinkEmailForm
              verified={emailVerified}
              currentEmail={session?.webAccount?.email ?? null}
              offerLogin={!hasLogin}
              onSuccess={() => setActiveSheet(null)}
              onLoginSaved={(credentials) => {
                setActiveSheet(null);
                setSavedCredentials(credentials);
              }}
            />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

function PrivacyItem({
  icon,
  iconBg,
  label,
  sublabel,
  linked,
  onClick,
}: {
  icon: React.ReactNode;
  iconBg: string;
  label: string;
  sublabel: string;
  linked?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="flex w-full items-center gap-3 rounded-2xl border border-[var(--color-border-soft)] bg-[var(--color-surface)] p-4 transition-all hover:bg-[var(--color-surface-high)] active:scale-[0.98]"
    >
      <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${iconBg}`}>
        {icon}
      </div>
      <div className="flex-1 text-left">
        <p className="text-sm font-medium text-[var(--brand-foreground)]">{label}</p>
        <p className="text-xs text-[var(--brand-muted-foreground)]">{sublabel}</p>
      </div>
      {linked && (
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-400">
          <Check className="h-3.5 w-3.5" />
        </span>
      )}
    </button>
  );
}

// ── Signing out everywhere else ──────────────────────────────────────────────

/**
 * Every other device and browser signed in to this account leaves it within a
 * minute (each asks the server at most once a minute); this one stays. The
 * server hands this browser a fresh session for that, so nothing here has to
 * sign back in.
 */
function SignOutEverywhereForm({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  const mutation = useMutation({
    mutationFn: signOutOtherDevices,
    onSuccess: () => {
      toast.success(t("signOutEverywhere.done"));
      onDone();
    },
    onError: (err: unknown) => {
      const status = (err as { response?: { status?: number } })?.response?.status;
      // 409: the panel cannot keep the moment for this account (an older
      // panel, or no web account) — trying again will not change that.
      toast.error(t(status === 409 ? "signOutEverywhere.unavailable" : "signOutEverywhere.failed"));
    },
  });

  return (
    <div className="space-y-4">
      <p className="text-sm text-[var(--brand-muted-foreground)]">{t("signOutEverywhere.body")}</p>
      <div className="flex flex-col gap-2">
        <Button
          type="button"
          variant="destructive"
          className="w-full"
          disabled={mutation.isPending}
          onClick={() => mutation.mutate()}
        >
          {mutation.isPending ? t("common.loading") : t("signOutEverywhere.confirm")}
        </Button>
        <Button type="button" variant="outline" className="w-full" disabled={mutation.isPending} onClick={onDone}>
          {t("signOutEverywhere.cancel")}
        </Button>
      </div>
    </div>
  );
}

// ── Telegram linking ─────────────────────────────────────────────────────────

/**
 * The fresh session check before linking a Telegram or an e-mail and before a
 * password change (`lib/session-check.ts`): a session signed out elsewhere goes
 * to sign-in, and a panel that could not say is told as such — not as "could
 * not link", which sends the customer looking for a problem with the address.
 * `true` when the error was one of those two and has been handled.
 */
function sessionRefusalHandled(err: unknown, t: (key: string) => string): boolean {
  const refusal = readSessionCheckRefusal(err);
  if (refusal === "revoked") {
    leaveForSignIn();
    return true;
  }
  if (refusal === "unavailable") {
    toast.error(t("auth.sessionCheckUnavailable"));
    return true;
  }
  return false;
}

function LinkTelegramForm({ linked }: { linked: boolean }) {
  const { t } = useTranslation();
  const [code, setCode] = useState<string | null>(null);
  const [botUsername, setBotUsername] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () => initiateTelegramLink(),
    onSuccess: (data) => {
      setCode(data.code);
      setBotUsername(data.botUsername);
    },
    onError: (err: unknown) => {
      if (sessionRefusalHandled(err, t)) return;
      const status = (err as { response?: { status?: number } })?.response?.status;
      if (status === 409) {
        toast.error(t("privacy.telegramAlreadyLinked"));
      } else {
        toast.error(t("privacy.linkError"));
      }
    },
  });

  const deepLink =
    code && botUsername ? `https://t.me/${botUsername}?start=link_${code}` : null;

  if (linked && code === null) {
    return (
      <div className="py-4 space-y-3">
        <div className="flex items-center gap-2 rounded-xl bg-emerald-500/10 p-3 text-emerald-400">
          <Check className="h-4 w-4 shrink-0" />
          <p className="text-sm">{t("privacy.telegramLinkedHint")}</p>
        </div>
        <p className="text-xs text-[var(--brand-muted-foreground)]">{t("privacy.telegramRelinkHint")}</p>
        <Button
          variant="outline"
          className="w-full"
          disabled={mutation.isPending}
          onClick={() => mutation.mutate()}
        >
          {mutation.isPending ? t("common.loading") : t("privacy.generateCode")}
        </Button>
      </div>
    );
  }

  return (
    <div className="py-4 space-y-4">
      <p className="text-sm text-muted-foreground">{t("privacy.linkTelegramHint")}</p>

      {code === null ? (
        <Button
          className="w-full"
          style={{ backgroundColor: "var(--brand-primary)", color: "var(--brand-primary-fg)" }}
          disabled={mutation.isPending}
          onClick={() => mutation.mutate()}
        >
          {mutation.isPending ? t("common.loading") : t("privacy.generateCode")}
        </Button>
      ) : (
        <div className="space-y-4">
          {/* Code display */}
          <div className="space-y-2">
            <Label>{t("privacy.yourCode")}</Label>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(code);
                toast.success(t("common.copied"));
              }}
              className="flex w-full items-center justify-between rounded-xl border border-[var(--color-border-soft)] bg-[var(--color-surface)] px-4 py-3 transition-colors hover:bg-[var(--color-surface-high)]"
            >
              <span className="font-mono text-2xl tracking-[0.3em] text-[var(--brand-foreground)]">{code}</span>
              <Copy className="h-4 w-4 text-[var(--brand-muted-foreground)]" />
            </button>
          </div>

          <p className="text-xs text-[var(--brand-muted-foreground)]">{t("privacy.telegramCodeInstructions")}</p>

          {deepLink && (
            <Button asChild className="w-full" style={{ backgroundColor: "var(--brand-primary)", color: "var(--brand-primary-fg)" }}>
              <a href={deepLink} target="_blank" rel="noopener noreferrer">
                {t("privacy.openBot")}
              </a>
            </Button>
          )}

          <Button variant="ghost" className="w-full" onClick={() => mutation.mutate()} disabled={mutation.isPending}>
            {t("privacy.regenerateCode")}
          </Button>
        </div>
      )}
    </div>
  );
}

// ── Email linking ──────────────────────────────────────────────────────────

function LinkEmailForm({
  verified,
  currentEmail,
  offerLogin,
  onSuccess,
  onLoginSaved,
}: {
  verified: boolean;
  currentEmail: string | null;
  /**
   * The customer has no login yet (they came in through the bot or the Mini
   * App). Once the address is confirmed they are OFFERED one, once, and may
   * decline: nothing here forces it, and nothing asks again on a later visit.
   */
  offerLogin: boolean;
  onSuccess: () => void;
  onLoginSaved: (credentials: SavedCredentials) => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [step, setStep] = useState<"email" | "code" | "offer">("email");
  const [email, setEmail] = useState(currentEmail ?? "");
  const [code, setCode] = useState("");

  const initiateMutation = useMutation({
    mutationFn: () => initiateEmailLink(email.trim()),
    onSuccess: (data) => {
      if (data.success) {
        toast.success(t("privacy.emailCodeSent"));
        setStep("code");
      } else {
        toast.error(data.message || t("privacy.linkError"));
      }
    },
    onError: (err: unknown) => {
      if (sessionRefusalHandled(err, t)) return;
      const response = (err as { response?: { status?: number; data?: { code?: string } } } | null)
        ?.response;
      const status = response?.status;
      const code = response?.data?.code;
      if (status === 409) {
        toast.error(t("privacy.emailAlreadyLinked"));
      } else if (status === 404 && code === "EMAIL_LINK_UNAVAILABLE") {
        // The panel does not know this account (a panel older than the one that
        // makes it, or a customer it has deleted) - trying again will not help.
        toast.error(t("privacy.emailLinkUnavailable"));
      } else if (status === 400 && code === "EMAIL_REJECTED") {
        toast.error(t("privacy.emailInvalid"));
      } else if (status === 429) {
        toast.error(t("privacy.emailTooManyRequests"));
      } else {
        toast.error(t("privacy.linkError"));
      }
    },
  });

  const verifyMutation = useMutation({
    mutationFn: () => verifyEmailLink(code.trim()),
    onSuccess: (data) => {
      if (data.verified) {
        toast.success(t("privacy.emailVerified"));
        void queryClient.invalidateQueries({ queryKey: SESSION_QUERY_KEY });
        // With no login yet, the address just proved is the moment to offer one.
        if (offerLogin) setStep("offer");
        else onSuccess();
      } else {
        toast.error(t("privacy.emailCodeInvalid"));
      }
    },
    onError: (err: unknown) => {
      if (sessionRefusalHandled(err, t)) return;
      const status = (err as { response?: { status?: number } })?.response?.status;
      if (status === 410) {
        toast.error(t("privacy.emailCodeExpired"));
      } else if (status === 409) {
        // Taken by another account between the code being sent and entered.
        toast.error(t("privacy.emailAlreadyLinked"));
        setStep("email");
      } else if (status === 429) {
        toast.error(t("privacy.emailTooManyAttempts"));
        setStep("email");
      } else {
        toast.error(t("privacy.emailCodeInvalid"));
      }
    },
  });

  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  if (step === "offer") {
    return (
      <div className="py-4" data-testid="login-offer">
        <div className="flex items-center gap-2 rounded-xl bg-emerald-500/10 p-3 text-emerald-400">
          <Check className="h-4 w-4 shrink-0" />
          <p className="text-sm">{t("privacy.emailVerifiedHint", { email: email.trim() })}</p>
        </div>
        <p className="mt-4 text-sm font-medium text-[var(--brand-foreground)]">{t("privacy.setLoginOfferTitle")}</p>
        <p className="mt-1 text-xs text-[var(--brand-muted-foreground)]">{t("privacy.setLoginOfferBody")}</p>
        <SetLoginPasswordForm hint={null} onSaved={onLoginSaved} onLater={onSuccess} />
      </div>
    );
  }

  if (verified && step === "email" && !initiateMutation.isPending) {
    return (
      <div className="py-4 space-y-3">
        <div className="flex items-center gap-2 rounded-xl bg-emerald-500/10 p-3 text-emerald-400">
          <Check className="h-4 w-4 shrink-0" />
          <p className="text-sm">{t("privacy.emailVerifiedHint", { email: currentEmail ?? "" })}</p>
        </div>
        <p className="text-xs text-[color:var(--brand-muted-foreground)]">{t("privacy.emailRelinkHint")}</p>
        <div className="space-y-2">
          <Label>Email</Label>
          <Input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="user@example.com"
          />
        </div>
        <Button
          variant="outline"
          className="w-full"
          disabled={!emailValid || initiateMutation.isPending}
          onClick={() => initiateMutation.mutate()}
        >
          {t("privacy.sendVerification")}
        </Button>
      </div>
    );
  }

  return (
    <div className="py-4 space-y-4">
      {step === "email" ? (
        <>
          <p className="text-sm text-muted-foreground">{t("privacy.linkEmailHint")}</p>
          <div className="space-y-2">
            <Label>Email</Label>
            <Input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="user@example.com"
            />
          </div>
          <Button
            className="w-full"
            style={{ backgroundColor: "var(--brand-primary)", color: "var(--brand-primary-fg)" }}
            disabled={!emailValid || initiateMutation.isPending}
            onClick={() => initiateMutation.mutate()}
          >
            {initiateMutation.isPending ? t("common.loading") : t("privacy.sendVerification")}
          </Button>
        </>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {t("privacy.emailCodeHint", { email: email.trim() })}
          </p>
          <div className="space-y-2">
            <Label>{t("privacy.verificationCode")}</Label>
            <Input
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              placeholder="000000"
              className="text-center font-mono text-xl tracking-[0.4em]"
            />
          </div>
          <Button
            className="w-full"
            style={{ backgroundColor: "var(--brand-primary)", color: "var(--brand-primary-fg)" }}
            disabled={code.length !== 6 || verifyMutation.isPending}
            onClick={() => verifyMutation.mutate()}
          >
            {verifyMutation.isPending ? t("common.loading") : t("common.confirm")}
          </Button>
          <Button
            variant="ghost"
            className="w-full"
            onClick={() => {
              setStep("email");
              setCode("");
            }}
          >
            {t("common.back")}
          </Button>
        </>
      )}
    </div>
  );
}

// ── Change password ──────────────────────────────────────────────────────────

/**
 * A real `<form>` with named, autocomplete-tagged fields and a hidden username:
 * that is what lets a password manager offer the saved password for "current"
 * and save the new one against the right account. It used to be three loose
 * controls with a click handler, which no password manager recognises.
 */
function ChangePasswordForm({ login, onSuccess }: { login: string; onSuccess: () => void }) {
  const { t } = useTranslation();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");

  const mutation = useMutation({
    mutationFn: async () => {
      // Both passwords in the clear, the current one's digest beside it: the
      // panel verifies the text, falls back to the digest for an account whose
      // row still holds `scrypt(sha256(password))`, and stores the new password
      // in the plain-text shape.
      const currentHash = await sha256(currentPassword);
      return changePasswordAuth({
        currentPassword,
        currentPasswordHash: currentHash,
        newPassword,
      });
    },
    onSuccess: () => {
      toast.success(t("privacy.passwordChanged"));
      onSuccess();
    },
    onError: (err: unknown) => {
      if (sessionRefusalHandled(err, t)) return;
      toast.error(t("privacy.passwordError"));
    },
  });

  const canSubmit = currentPassword.length > 0 && newPassword.length >= 8 && !mutation.isPending;

  return (
    <form
      className="py-4 space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (canSubmit) mutation.mutate();
      }}
    >
      <input
        type="text"
        name="username"
        autoComplete="username"
        value={login}
        readOnly
        hidden
        tabIndex={-1}
        aria-hidden="true"
      />
      <div className="space-y-2">
        <Label htmlFor="privacy-current-password">{t("privacy.currentPassword")}</Label>
        <Input
          id="privacy-current-password"
          name="current-password"
          type="password"
          autoComplete="current-password"
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
          placeholder="••••••••"
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="privacy-new-password">{t("privacy.newPassword")}</Label>
        <Input
          id="privacy-new-password"
          name="new-password"
          type="password"
          autoComplete="new-password"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          placeholder="••••••••"
        />
      </div>
      <Button
        type="submit"
        className="w-full"
        style={{ backgroundColor: "var(--brand-primary)", color: "var(--brand-primary-fg)" }}
        disabled={!canSubmit}
      >
        {mutation.isPending ? t("common.loading") : t("privacy.changePassword")}
      </Button>
    </form>
  );
}

async function sha256(message: string): Promise<string> {
  const msgBuffer = new TextEncoder().encode(message);
  const hashBuffer = await crypto.subtle.digest("SHA-256", msgBuffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}
