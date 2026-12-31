import { ProfileAvailability } from "@/features/activity/visibility";
import { lazy, Suspense, useEffect, useId, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import { useTranslation } from "react-i18next";
import {
  ChevronRight,
  CircleHelp,
  BookOpen,
  CreditCard,
  Globe,
  GraduationCap,
  LogOut,
  MessageSquare,
  Bell,
  Shield,
  CheckCircle2,
  Tag,
  Download,
  Share,
  PackagePlus,
  WalletCards,
  Moon,
  Sun,
} from "lucide-react";

import { useSession } from "@/hooks/use-session";
import { useInstallPrompt } from "@/hooks/use-install-prompt";
import { updateLanguage, getNotifications, getPaymentMethods } from "@/lib/api-client";
import { supportUnreadTotal } from "@/lib/support-unread";
import { hasManageablePaymentMethods } from "@/lib/api-client/payment-methods";
import { normalizeNavItems } from "@/components/layout/nav-config";
import { setLocale, languageOptionsFor } from "@/i18n/i18n";
import { profileStatusOf } from "@/lib/profile-status";
import { useBranding } from "@/lib/branding-provider";
import { useOnboardingContext } from "@/features/onboarding/onboarding-tour-controller";
import { useIsDesktop } from "@/hooks/use-is-desktop";
import { useSignOut } from "@/features/auth/use-sign-out";
import { profileName } from "@/components/layout/profile-name";
import { AvatarEditor } from "./avatar-editor";
import { ProfileNotices } from "./profile-notices";
import { SignOutConfirmDialog } from "@/components/layout/sign-out-confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FlagIcon } from "@/components/ui/flag-icon";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

const BusinessGames = lazy(() => import("@/features/extensions/business-games"));

export default function SettingsPage() {
  const [params] = useSearchParams();
  const pageId = params.get("extensionPage");
  return pageId === null ? <SettingsHome /> : <ProfileNotices pageId={pageId} />;
}

function SettingsHome() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { session } = useSession();
  const { branding, emailEnabled, locales, themeMode, canChooseThemeMode, setThemeMode } = useBranding();
  // The languages the OPERATOR offers, from `locales` in the public config, and
  // not the two options this dialog used to hardcode: the panel's list is an
  // operator's decision, and one who listed a single language saw a choice they
  // had switched off.
  const languageOptions = languageOptionsFor(locales);
  const { replayTour } = useOnboardingContext();
  const install = useInstallPrompt();
  const [showLogoutDialog, setShowLogoutDialog] = useState(false);
  const [showLangDialog, setShowLangDialog] = useState(false);
  const [showThemeModeDialog, setShowThemeModeDialog] = useState(false);
  const [showInstallHelp, setShowInstallHelp] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();

  /**
   * Deep link from the "Install the app" quest: `/settings?install=1`.
   *
   * The sheet is opened rather than the native prompt fired directly. A
   * deferred `beforeinstallprompt` must be spent from inside a user gesture,
   * and arriving on a page is not one — the same reason a payment redirect
   * cannot open a tab on the way back. The button inside the sheet is the
   * gesture. The parameter is stripped so a refresh or a back does not
   * re-open the sheet over a page the reader came back to for something else.
   */
  const installRequested = searchParams.has("install");
  if (installRequested && !showInstallHelp) setShowInstallHelp(true);
  useEffect(() => {
    if (!installRequested) return;
    const next = new URLSearchParams(searchParams);
    next.delete("install");
    setSearchParams(next, { replace: true });
  }, [installRequested, searchParams, setSearchParams]);

  // Support indicator: count UNREAD support replies (the operator answered and
  // the user hasn't opened the ticket yet). Driven by the same notification
  // feed + `['notifications']` cache as the bell, so it (a) reflects the real
  // number of unread replies — not just "1 ticket" — and (b) clears the moment
  // the user opens the ticket (which marks the support_reply events read and
  // invalidates this key), instead of lingering until the user replies.
  const { data: notifData } = useQuery({
    queryKey: ["notifications"],
    queryFn: ({ signal }) => getNotifications(1, 20, { signal }),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
  // «Способы оплаты» is shown only to a customer with something there to
  // manage; the way in is picking «для автоматического списания» at checkout.
  // Same key as the payment step, so one read serves both.
  const { data: paymentMethodsData } = useQuery({
    queryKey: ["payment-methods"],
    queryFn: getPaymentMethods,
    staleTime: 15_000,
    retry: false,
  });
  // A card to manage, or automatic charging the provider runs (Platega).
  const hasPaymentMethods = hasManageablePaymentMethods(paymentMethodsData);
  const supportUnread = supportUnreadTotal(notifData);

  // Signing out lives in `useSignOut` because the sidebar offers it too on
  // desktop, and the two must mean exactly the same thing — including on the
  // error branch, where the cache still has to be cleared for somebody who
  // asked to leave.
  const signOutMutation = useSignOut();
  // Desktop moves this control into the sidebar. Hidden here rather than
  // removed, because mobile and the Telegram Mini App have no sidebar at all
  // — `useIsDesktop` returns false inside a Mini App by design.
  const isDesktop = useIsDesktop();

  function changeLang(lang: "en" | "ru") {
    setLocale(lang);
    updateLanguage(lang.toUpperCase()).catch(() => {});
    toast.success(t("settings.languageUpdated", { lng: lang }));
    setShowLangDialog(false);
  }

  if (!session) return null;

  const displayName = profileName(session);
  const handle = session.username ? `@${session.username}` : session.webAccount?.login;

  // The panel's OWN answer, not a placeholder. This line used to read
  // `t("settings.statusActive")` unconditionally, so a blocked account was told
  // «Активен» on the one screen that should say otherwise. An older panel sends
  // neither field, which keeps the active wording and no dates
  // (`lib/profile-status.ts`).
  const status = profileStatusOf(session);
  const statusText = status.blocked ? t("settings.statusBlocked") : t("settings.statusActive");
  const statusDot = status.blocked ? "bg-red-400" : "bg-emerald-400";

  // The address the install instructions inside Telegram point at. `origin`, not
  // `href`: the user is going to retype or copy this into another browser, and
  // the current route is neither where they need to land nor short enough to
  // read. Empty outside a browser, which is unreachable here (this file is only
  // ever rendered client-side) but keeps the expression total.
  const cabinetOrigin = typeof window === "undefined" ? "" : window.location.origin;

  // Resolve a menu icon's colour from the branding strategy:
  //   default → the icon's own accent (Tailwind class kept by the caller),
  //   theme   → brand primary, custom → per-icon colour (fallback: primary).
  const iconMode = branding.iconColorMode ?? "default";
  function iconTint(key: string): string | undefined {
    if (iconMode === "theme") return branding.primary;
    if (iconMode === "custom") return branding.iconColors?.[key] ?? branding.primary;
    return undefined; // default → keep the icon's own accent class
  }

  return (
    <div className="@container min-h-full px-5 pt-[calc(1.5rem+var(--page-safe-top))] pb-6">
      {/* ── Profile Header ── */}
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        className="mb-6 flex flex-col items-center text-center text-(--brand-muted-foreground) [overflow-wrap:anywhere]"
      >
        <AvatarEditor key={session.id ?? session.telegramId} session={session} name={displayName} />
        <h1 className="mt-3 max-w-full text-xl font-semibold tracking-tight text-(--brand-foreground)">
          {displayName || t("settings.user")}
        </h1>
        {handle && handle !== displayName && <p className="max-w-full text-sm">{handle}</p>}
        <p className="mt-1.5 flex items-center gap-1.5 text-xs">
          <span aria-hidden className={`size-2 rounded-full ${statusDot}`} />
          {statusText}
        </p>
      </motion.div>

      <ProfileNotices />
      {session.id && !session.isBlocked && <Suspense fallback={null}><BusinessGames key={session.id} preferred={searchParams.get("app") ?? undefined} route={searchParams.get("route") ?? undefined} /></Suspense>}

      {/* ── Menu Items ── */}
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.06 }}
        className="grid items-start gap-5 @2xl:grid-cols-2"
      >
        <div className="min-w-0 space-y-5">
          <ProfileGroup title={t("settings.groups.account")}>
            {!normalizeNavItems(branding.navItems ?? []).some((item) => item.id === "activity" && item.visible) && (
              <ProfileAvailability>{(title, icon) => <MenuItem
                icon={icon}
                iconBg="bg-(--color-surface-high) text-(--brand-ink-text)"
                tint={iconTint("activity")}
                label={title}
                sublabel={t("settings.activityEntry")}
                onClick={() => navigate("/activity")}
              />}</ProfileAvailability>
            )}
            <MenuItem
              icon={<Shield className="h-5 w-5" />}
              iconBg="bg-emerald-500/10 text-emerald-400"
              tint={iconTint("privacy")}
              label={t("settings.privacy")}
              sublabel={t(emailEnabled ? "settings.privacySub" : "settings.privacyWithoutEmail")}
              onClick={() => navigate("/settings/privacy")}
            />
            <MenuItem
              icon={<Bell className="h-5 w-5" />}
              iconBg="bg-blue-500/10 text-blue-400"
              tint={iconTint("notifications")}
              label={t("settings.notifications")}
              sublabel={t("settings.notificationsSub")}
              onClick={() => navigate("/settings/notifications")}
            />
          </ProfileGroup>
          <ProfileGroup title={t("settings.groups.finance")}>
            <MenuItem
              icon={<CreditCard className="h-5 w-5" />}
              iconBg="bg-amber-500/10 text-amber-400"
              tint={iconTint("transactions")}
              label={t("settings.transactions")}
              sublabel={t("settings.transactionsSub")}
              onClick={() => navigate("/settings/transactions")}
            />
            {hasPaymentMethods && (
              <MenuItem
                icon={<WalletCards className="h-5 w-5" />}
                iconBg="bg-violet-500/10 text-violet-400"
                tint={iconTint("paymentMethods")}
                label={t("settings.paymentMethods")}
                sublabel={t("settings.paymentMethodsSub")}
                onClick={() => navigate("/settings/payment-methods")}
              />
            )}
            <MenuItem
              icon={<PackagePlus className="h-5 w-5" />}
              iconBg="bg-emerald-500/10 text-emerald-400"
              tint={iconTint("addons")}
              label={t("settings.addons")}
              sublabel={t("settings.addonsSub")}
              onClick={() => navigate("/settings/add-ons")}
            />
            <MenuItem
              icon={<Tag className="h-5 w-5" />}
              iconBg="bg-violet-500/10 text-violet-400"
              tint={iconTint("promocodes")}
              label={t("settings.promocodes")}
              sublabel={t("settings.promocodesSub")}
              onClick={() => navigate("/settings/promocodes")}
            />
          </ProfileGroup>
        </div>
        <div className="min-w-0 space-y-5">
          <ProfileGroup title={t("settings.groups.app")}>
            <MenuItem
              icon={<Globe className="h-5 w-5" />}
              iconBg="bg-violet-500/10 text-violet-400"
              tint={iconTint("language")}
              label={t("settings.language")}
              sublabel={i18n.language === "ru" ? t("common.languageRu") : t("common.languageEn")}
              onClick={() => setShowLangDialog(true)}
            />
            {canChooseThemeMode && (
              <MenuItem
                icon={themeMode === "light" ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
                iconBg="bg-(--brand-ink)/10 text-(--brand-ink-text)"
                tint={iconTint("themeMode")}
                label={t("settings.themeMode")}
                sublabel={themeMode === "light" ? t("settings.themeModeLight") : t("settings.themeModeDark")}
                onClick={() => setShowThemeModeDialog(true)}
              />
            )}
            {install.canInstall || install.isIos || install.isTelegramWebview ? (
              <MenuItem
                icon={<Download className="h-5 w-5" />}
                iconBg="bg-(--brand-ink)/10 text-(--brand-ink-text)"
                tint={iconTint("install")}
                label={t("settings.installApp")}
                sublabel={
                  // Inside Telegram the row must not promise the home screen: that
                  // webview has no native prompt to fire and no Share sheet to add
                  // from. `canInstall` still wins over it, because a captured event
                  // is a browser's own verdict and outranks our inference — see
                  // `useInstallPrompt`.
                  install.isTelegramWebview && !install.canInstall
                    ? t("settings.installAppSubTelegram")
                    : t("settings.installAppSub")
                }
                onClick={() => {
                  if (install.canInstall) {
                    void install.promptInstall();
                  } else {
                    setShowInstallHelp(true);
                  }
                }}
              />
            ) : null}
          </ProfileGroup>
          <ProfileGroup title={t("settings.groups.help")}>
            <MenuItem
              icon={<MessageSquare className="h-5 w-5" />}
              iconBg="bg-(--brand-ink)/10 text-(--brand-ink-text)"
              tint={iconTint("support")}
              label={t("settings.support")}
              sublabel={t("settings.supportSub")}
              badge={supportUnread}
              onClick={() => navigate("/support")}
            />
            <MenuItem
              icon={<CircleHelp className="h-5 w-5" />}
              iconBg="theme-surface-high text-[var(--brand-muted-foreground)]"
              tint={iconTint("faq")}
              label={t("settings.faq")}
              sublabel={t("settings.faqSub")}
              onClick={() => navigate("/settings/faq")}
            />
            <MenuItem
              icon={<GraduationCap className="h-5 w-5" />}
              iconBg="bg-sky-500/10 text-sky-400"
              tint={iconTint("tutorial")}
              label={t("settings.replayTutorial")}
              sublabel={t("settings.replayTutorialSub")}
              onClick={() => {
                navigate("/dashboard");
                // Let the dashboard mount before spotlighting its elements.
                setTimeout(() => replayTour(), 400);
              }}
            />
            {/* The four-step «Знакомство» page (`/onboarding`) lost its automatic
            redirect: it stood in the way of exactly the customer the tour
            above is for, and marked that tour seen on the way out. It stays
            reachable, by hand only, right next to the replay — and this row is
            what makes it reachable at all. It deliberately does NOT touch the
            onboarding flag (and does not call `replayTour`): reading the page
            must leave the dashboard tour due. */}
            <MenuItem
              icon={<BookOpen className="h-5 w-5" />}
              iconBg="bg-indigo-500/10 text-indigo-400"
              tint={iconTint("onboardingPage")}
              label={t("settings.onboardingPage")}
              sublabel={t("settings.onboardingPageSub")}
              onClick={() => navigate("/onboarding")}
            />
          </ProfileGroup>
        </div>
      </motion.div>

      {/* ── Logout (mobile / Mini App only — desktop has it in the sidebar) ── */}
      {!isDesktop && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.12 }}
          className="mt-6"
        >
          <button
            onClick={() => setShowLogoutDialog(true)}
            className="flex w-full items-center justify-center gap-2 rounded-[var(--radius-card)] bg-(--color-destructive)/5 p-4 text-(--color-destructive) transition-colors hover:bg-(--color-destructive)/10"
          >
            <LogOut className="h-5 w-5" />
            <span className="text-sm font-medium">{t("settings.signOut")}</span>
          </button>
        </motion.div>
      )}

      {/* ── Language Dialog (centered) ── */}
      <Dialog open={showLangDialog} onOpenChange={setShowLangDialog}>
        <DialogContent className="max-w-xs" aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>{t("settings.changeLanguage")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-2 py-1">
            {languageOptions.map((option) => (
              <LangOption
                key={option.code}
                code={option.flag}
                label={t(option.labelKey)}
                active={i18n.language === option.code}
                onClick={() => changeLang(option.code)}
              />
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={showThemeModeDialog} onOpenChange={setShowThemeModeDialog}>
        <DialogContent className="max-w-xs">
          <DialogHeader>
            <DialogTitle>{t("settings.themeMode")}</DialogTitle>
            <DialogDescription>{t("settings.themeModeDescription")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-1">
            <ThemeModeOption
              mode="light"
              label={t("settings.themeModeLight")}
              active={themeMode === "light"}
              onClick={() => {
                setThemeMode("light");
                setShowThemeModeDialog(false);
              }}
            />
            <ThemeModeOption
              mode="dark"
              label={t("settings.themeModeDark")}
              active={themeMode === "dark"}
              onClick={() => {
                setThemeMode("dark");
                setShowThemeModeDialog(false);
              }}
            />
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={showInstallHelp} onOpenChange={setShowInstallHelp}>
        <DialogContent className="max-w-xs">
          {/*
            Branch order matches the menu row's own logic: a captured
            `beforeinstallprompt` is the browser's verdict and outranks any
            inference we make from the user agent, so it comes first. The last
            branch is the one that had nowhere to go before — Firefox, a
            desktop browser that never offered the event, or somebody who
            already installed and arrived here from the quest anyway.
          */}
          {install.canInstall ? (
            <>
              <DialogHeader>
                <DialogTitle>{t("settings.installPromptTitle", { brand: branding.brandName })}</DialogTitle>
                <DialogDescription>{t("settings.installPromptIntro")}</DialogDescription>
              </DialogHeader>
              <Button
                className="mt-2 w-full gap-2"
                onClick={() => {
                  setShowInstallHelp(false);
                  void install.promptInstall();
                }}
              >
                <Download className="h-4 w-4" />
                {t("settings.installPromptAction")}
              </Button>
            </>
          ) : install.isTelegramWebview ? (
            <>
              <DialogHeader>
                <DialogTitle>{t("settings.installTelegramTitle", { brand: branding.brandName })}</DialogTitle>
                <DialogDescription>{t("settings.installTelegramIntro")}</DialogDescription>
              </DialogHeader>
              <ol className="space-y-3 py-1 text-sm text-[color:var(--brand-muted-foreground)]">
                <li className="flex items-start gap-2">
                  <Globe className="mt-0.5 h-4 w-4 shrink-0 text-(--brand-ink)" />
                  <span>
                    {t("settings.installTelegramStep1")}
                    {/*
                      The address as TEXT, not as a link, and not behind an
                      "open in browser" button. Every route out of here leads
                      back in: `window.open` is unreliable in this webview, and
                      Telegram's own `openLink` bridge opens Telegram's in-app
                      browser — the very context that cannot install. A control
                      that returns the user to where they already are would be a
                      second lie on top of the one this dialog exists to undo.
                    */}
                    <span className="mt-1 block font-mono text-xs break-all text-[var(--brand-foreground)]">
                      {cabinetOrigin}
                    </span>
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Download className="mt-0.5 h-4 w-4 shrink-0 text-(--brand-ink)" />
                  <span>{t("settings.installTelegramStep2")}</span>
                </li>
              </ol>
            </>
          ) : install.isIos ? (
            <>
              <DialogHeader>
                <DialogTitle>{t("settings.installIosTitle", { brand: branding.brandName })}</DialogTitle>
                <DialogDescription>{t("settings.installIosIntro")}</DialogDescription>
              </DialogHeader>
              <ol className="space-y-3 py-1 text-sm text-[color:var(--brand-muted-foreground)]">
                <li className="flex items-center gap-2">
                  <Share className="h-4 w-4 shrink-0 text-(--brand-ink)" />
                  <span>{t("settings.installIosStep1")}</span>
                </li>
                <li className="flex items-center gap-2">
                  <Download className="h-4 w-4 shrink-0 text-(--brand-ink)" />
                  <span>{t("settings.installIosStep2")}</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-(--brand-ink)" />
                  <span>{t("settings.installIosStep3")}</span>
                </li>
              </ol>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>
                  {install.isStandalone
                    ? t("settings.installAlreadyTitle")
                    : t("settings.installUnavailableTitle")}
                </DialogTitle>
                <DialogDescription>
                  {install.isStandalone
                    ? t("settings.installAlreadyIntro")
                    : t("settings.installUnavailableIntro")}
                </DialogDescription>
              </DialogHeader>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* ── Logout Dialog (shared with the desktop sidebar) ── */}
      <SignOutConfirmDialog
        open={showLogoutDialog}
        onOpenChange={setShowLogoutDialog}
        onConfirm={signOutMutation.signOut}
        isPending={signOutMutation.isPending}
      />
    </div>
  );
}

function ProfileGroup({ title, children }: { title: string; children: React.ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="mb-2 px-1 text-[15px] font-semibold text-(--brand-foreground)">{title}</h2>
      <div className="divide-y divide-(--color-border-soft) overflow-hidden rounded-[var(--radius-card)] border border-(--color-border-soft) bg-(--color-surface)">
        {children}
      </div>
    </section>
  );
}

function MenuItem({
  icon,
  iconBg,
  tint,
  label,
  sublabel,
  onClick,
  badge,
}: {
  icon: React.ReactNode;
  iconBg: string;
  /** When set (theme/custom modes), tints the icon + its background inline. */
  tint?: string;
  label: string;
  sublabel?: string;
  onClick: () => void;
  /** Optional unread/attention count shown as a pill before the chevron. */
  badge?: number;
}) {
  // When a tint is provided we drop the per-icon accent class and paint the
  // glyph + a soft matching background from the single tint colour.
  const tinted = tint
    ? {
        className: "",
        style: {
          color: tint,
          backgroundColor: `color-mix(in oklab, ${tint} 12%, transparent)`,
        } as React.CSSProperties,
      }
    : { className: iconBg, style: undefined };
  return (
    <button
      onClick={onClick}
      className="flex w-full items-center gap-3 px-4 py-3 transition-colors hover:bg-(--color-surface-high) focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--brand-ink-text) active:bg-(--color-surface-high)"
    >
      <div
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${tinted.className}`}
        style={tinted.style}
      >
        {icon}
      </div>
      <div className="flex-1 text-left min-w-0">
        <p className="text-sm font-medium text-[color:var(--brand-foreground)]">{label}</p>
        {sublabel && (
          <p className="text-xs text-[color:var(--brand-muted-foreground)]">{sublabel}</p>
        )}
      </div>
      {badge !== undefined && badge > 0 && (
        <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-(--brand-primary) px-1.5 text-[10px] font-bold text-(--brand-primary-fg)">
          {badge > 99 ? "99+" : badge}
        </span>
      )}
      <ChevronRight className="h-4 w-4 shrink-0 text-[color:var(--brand-muted-foreground)]" />
    </button>
  );
}

// ── LangOption ──────────────────────────────────────────────────────────────

function LangOption({
  code,
  label,
  active,
  onClick,
}: {
  code: "RU" | "GB";
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`flex w-full items-center gap-3 rounded-xl border p-3.5 transition-all active:scale-[0.98] ${
        active
          ? "border-(--brand-ink)/50 bg-(--brand-ink)/5"
          : "border-[color:var(--color-border-soft)] hover:border-[color:var(--color-border-strong)]"
      }`}
    >
      <FlagIcon code={code} className="h-5 w-7" />
      <span className="flex-1 text-left text-sm font-medium">{label}</span>
      {active && <CheckCircle2 className="h-4 w-4" style={{ color: "var(--brand-ink)" }} />}
    </button>
  );
}

function ThemeModeOption({
  mode,
  label,
  active,
  onClick,
}: {
  mode: "light" | "dark";
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  const Icon = mode === "light" ? Sun : Moon;
  return (
    <button
      onClick={onClick}
      className={`flex w-full items-center gap-3 rounded-xl border p-3.5 transition-all active:scale-[0.98] ${
        active
          ? "border-(--brand-ink)/50 bg-(--brand-ink)/5"
          : "border-[color:var(--color-border-soft)] hover:border-[color:var(--color-border-strong)]"
      }`}
    >
      <Icon className="h-5 w-5 text-(--brand-ink)" />
      <span className="flex-1 text-left text-sm font-medium">{label}</span>
      {active && <CheckCircle2 className="h-4 w-4" style={{ color: "var(--brand-ink)" }} />}
    </button>
  );
}
