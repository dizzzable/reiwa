import { Routes, Route, Navigate, useLocation, useParams } from "react-router";
import { lazy, Suspense } from "react";
import { navLoaders } from "@/components/layout/nav-loaders";
import { useAdAttribution } from "@/hooks/use-ad-attribution";
import { useDeviceSignals } from "@/hooks/use-device-signals";
import { useTelegramWebApp } from "@/hooks/use-telegram-webapp";
import { useTelegramSafeArea } from "@/hooks/use-telegram-safe-area";

/**@/features/auth/tma-bootstrap-page
 * Reiwa SPA — root router.
 *
 * Two distinct entry points by design:
 *  - **`/`**         Web entry. Resolves the session cookie and either
 *                    pushes the browser user to `/dashboard` or `/sign-in`.
 *  - **`/tma`**      Telegram Mini App entry. Performs the
 *                    `bootstrapTelegram(initData)` handshake against the
 *                    reiwa BFF, sets the session cookie, lands on
 *                    `/dashboard`.
 *
 * `/bootstrap` stays as a thin context router so legacy deep-links
 * (older payment-return URLs, manual operator links) still work — it
 * just inspects `Telegram.WebApp.initData` and forwards to the right
 * entry above.
 */

/**
 * `/ref/<token>` — the share URL the bot hands out when no bot username is
 * configured. The register form reads the code from `?ref=`, so translate the
 * path segment into that query param instead of falling through to the
 * catch-all (which dropped the referral silently).
 */
function ReferralLinkRedirect() {
  const { token } = useParams<{ token: string }>();
  const { search } = useLocation();
  const code = (token ?? "").trim().slice(0, 64);
  // Carry the original query across. The register page reads UTM tags and the
  // ad-campaign marker straight off `window.location.search`, so rebuilding the
  // URL from scratch would silently drop campaign attribution for everyone who
  // arrives through a referral link — the opposite of what this route is for.
  const params = new URLSearchParams(search);
  if (code) params.set("ref", code);
  const query = params.toString();
  return <Navigate to={query ? `/register?${query}` : "/register"} replace />;
}

/**
 * `/subscribe` is the plans page.
 *
 * «Карта бота» in the panel listed `/subscribe` as «Покупка подписки» until
 * 23.09.2026, so buttons were set to it, and the cabinet never had such a page:
 * a Mini App opened on it fell through to the catch-all and showed the home
 * screen. It goes to `/plans`, query kept, so a button already saved with it
 * works without anyone editing it. The launch parameters this navigation drops
 * with the fragment were captured in `main.tsx` before the first render.
 */
function SubscribeAlias() {
  const { search } = useLocation();
  return <Navigate to={`/plans${search}`} replace />;
}

function ContestsAlias() {
  const { search, hash } = useLocation();
  return <Navigate to={{ pathname: "/events", search, hash }} replace />;
}

/**
 * `/welcome` is the sign-in form.
 *
 * It was the operator's web landing until 0.9.7.54, which shows none, and ads
 * and old links still point at it. It goes to `/sign-in` with the WHOLE query,
 * like `/subscribe` above: `utm_*`, `ref` and whatever an ad network appends
 * reach the form, whose link to registration carries the marks on
 * (`keepQuery`). The `campaign=ad_…` marker never reaches this far — the
 * server captures and strips it from the document request first
 * (`api/middleware/ad-capture.ts`).
 */
function WelcomeAlias() {
  const { search } = useLocation();
  return <Navigate to={`/sign-in${search}`} replace />;
}

function FaqAlias() {
  const { search, hash } = useLocation();
  return <Navigate to={{ pathname: "/settings/faq", search, hash }} replace />;
}

const ContextRouter = lazy(() => import("@/features/auth/context-router"));
// ── THE SHELL IS NOT PART OF THE ENTRY PAGE ──────────────────────────────
//
// These four were static imports of this module, which put the authenticated
// shell — the branded background, the page transition and the card effects
// (all of them `motion`), the channel gate's dialog (radix) — into the chunk
// every visitor downloads before the sign-in form. Each is only needed on its
// own routes: `/sign-in` never renders `StealthLayout`, a plain browser never
// opens `ChannelGate`. Loaded lazily, the entry page pays for the form and
// nothing else, while the first protected route fetches the shell exactly as
// it did before.
const StealthLayout = lazy(() => import("@/components/layout/stealth-layout"));
const LaunchAccountGate = lazy(() =>
  import("@/features/auth/launch-account-switch").then((module) => ({ default: module.LaunchAccountGate })),
);
const MagicLinkHandoff = lazy(() =>
  import("@/features/auth/magic-link-handoff").then((module) => ({ default: module.MagicLinkHandoff })),
);
const ChannelGate = lazy(() =>
  import("@/features/channel-gate/channel-gate").then((module) => ({ default: module.ChannelGate })),
);
const WebHomePage = lazy(() => import("@/features/auth/web-home-page"));
const TmaBootstrapPage = lazy(() => import("@/features/auth/tma-bootstrap-page"));

const RegisterPage = lazy(() => import("@/features/auth/register-page"));
const LegalPage = lazy(() => import("@/features/legal/legal-page"));
const RecoverPage = lazy(() => import("@/features/auth/recover-page"));
const RecoverSubscriptionPage = lazy(() => import("@/features/auth/recover-subscription-page"));
const ResetPasswordPage = lazy(() => import("@/features/auth/reset-password-page"));
const SignInPage = lazy(() => import("@/features/auth/sign-in-page"));
const ChangePasswordPage = lazy(() => import("@/features/auth/change-password-page"));
const DashboardPage = lazy(navLoaders["/dashboard"]);
const SubscriptionPage = lazy(
  () => import("@/features/subscription/subscription-page"),
);
const DevicesPage = lazy(navLoaders["/subscription/devices"]);
// The page with every instruction or the guided walk, as the panel's
// `connectScreenMode` says (`features/connect/connect-route.tsx`).
const ConnectPage = lazy(
  () => import("@/features/connect/connect-route"),
);
const ConnectOpenPage = lazy(
  () => import("@/features/connect/connect-open-page"),
);
const AuthOpenPage = lazy(() => import("@/features/auth/auth-open-page"));
const OpenInBrowserPage = lazy(() => import("@/features/auth/open-in-browser-page"));
const PartnerPage = lazy(navLoaders["/partner"]);
const PlansPage = lazy(navLoaders["/plans"]);
const PublicTariffsPage = lazy(() => import("@/features/plans/public-tariffs-page"));
const PurchasePage = lazy(() => import("@/features/purchase/purchase-page"));
const RenewalPage = lazy(() => import("@/features/renewal/renewal-page"));
const UpgradePage = lazy(() => import("@/features/upgrade/upgrade-page"));
const AddOnsPage = lazy(() => import("@/features/addons/addons-page"));
const PaymentReturn = lazy(
  () => import("@/features/payment/payment-return-page"),
);
const PaymentReturnTelegram = lazy(
  () => import("@/features/payment/payment-return-telegram-page"),
);
const ActivityPage = lazy(navLoaders["/activity"]);
const PromoPage = lazy(navLoaders["/promo"]);
const ReferralsPage = lazy(navLoaders["/referrals"]);
const SettingsPage = lazy(navLoaders["/settings"]);
const PrivacyPage = lazy(() => import("@/features/settings/privacy-page"));
const NotificationsSettingsPage = lazy(() => import("@/features/settings/notifications-page"));
const NotificationsFeedPage = lazy(() => import("@/features/settings/notifications-feed-page"));
const NotificationsPrefsPage = lazy(() => import("@/features/settings/notifications-settings-page"));
const TransactionsPage = lazy(() => import("@/features/settings/transactions-page"));
const PaymentMethodsPage = lazy(() => import("@/features/settings/payment-methods-page"));
const MyAddOnsPage = lazy(() => import("@/features/settings/my-addons-page"));
const ExtensionTabs = lazy(() => import("@/features/extensions/tabs"));
const FaqPage = lazy(navLoaders["/settings/faq"]);
const PromocodesSettingsPage = lazy(() => import("@/features/settings/promocodes-page"));
const SupportPage = lazy(navLoaders["/support"]);
const PointsExchangePage = lazy(() => import("@/features/referrals/points-exchange-page"));
const WheelPage = lazy(() => import("@/features/wheel/wheel-page"));
const EventsPage = lazy(() => import("@/features/events/events-page"));
const OnboardingPage = lazy(() => import("@/features/onboarding/onboarding-page"));
const ClaimPage = lazy(() => import("@/features/auth/claim-page"));
const FinishSetupPage = lazy(() => import("@/features/auth/finish-setup-page"));
const GuestSupportPage = lazy(() => import("@/features/support/guest-support-page"));

function PageLoader() {
  return (
    <div className="flex h-dvh items-center justify-center bg-(--brand-bg-primary)">
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-(--brand-ink) border-t-transparent" />
    </div>
  );
}

export default function App() {
  // Covers every Mini App entry path, including a direct /dashboard launch.
  const telegramBridge = useTelegramWebApp();
  useTelegramSafeArea(telegramBridge?.telegram);
  useAdAttribution();
  useDeviceSignals();
  return (
    <Suspense fallback={<PageLoader />}>
      {/* The account that opened the Mini App is the account shown: a cookie
          session of another Telegram account is switched for the launch's
          before anything below draws. OUTSIDE the channel gate, which asks
          about the session's account — inside it, B met A's channel screen.
          See `features/auth/launch-account-switch.tsx`. */}
      <LaunchAccountGate fallback={<PageLoader />}>
      {/* «Канал обязателен», Telegram Mini App only: until Telegram confirms
          the subscription, every route below except the sign-in handshake,
          /payment-return and /legal is replaced by the subscribe screen. In a
          plain browser this renders the routes and nothing else — see
          `features/channel-gate/channel-gate.tsx` for the rules and for why
          each of those routes is exempt. */}
      <ChannelGate fallback={<PageLoader />}>
        {/* A bot sign-in link (`?signin=`) on any path but `/` is handed to `/`
            before a route can redirect it away — the home page is the one place
            that spends the token. See `lib/magic-link.ts`. */}
        <MagicLinkHandoff>
        <Routes>
          {/* Entry points */}
          <Route path="/" element={<WebHomePage />} />
          <Route path="/tma" element={<TmaBootstrapPage />} />
          <Route path="/bootstrap" element={<ContextRouter />} />

          {/* Public auth pages */}
          <Route path="/welcome" element={<WelcomeAlias />} />
          <Route path="/contests" element={<ContestsAlias />} />
          <Route path="/faq" element={<FaqAlias />} />
          <Route path="/sign-in" element={<SignInPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/ref/:token" element={<ReferralLinkRedirect />} />
          <Route path="/subscribe" element={<SubscribeAlias />} />
          <Route path="/recover" element={<RecoverPage />} />
          <Route path="/recover/subscription" element={<RecoverSubscriptionPage />} />
          {/* A single-use password reset link lands here — from Telegram, e-mail
              or recovery by subscription link. Public: the link is the credential. */}
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/change-password" element={<ChangePasswordPage />} />
          <Route path="/claim" element={<ClaimPage />} />
          <Route path="/finish-setup" element={<FinishSetupPage />} />
          <Route path="/payment-return" element={<PaymentReturn />} />
          {/* Where the gateway sends a buyer who paid from the Mini App: a tap
              back to Telegram from whatever browser the payment ran in. Public
              — that browser has none of the Mini App's session. */}
          <Route path="/payment-return/telegram" element={<PaymentReturnTelegram />} />
          <Route path="/onboarding" element={<OnboardingPage />} />
          {/* Public reader for the operator's legal documents — the bot links
              here, and the sign-up form needs it before an account exists. */}
          <Route path="/legal" element={<LegalPage />} />
          {/* Public anonymous support — no login required. */}
          <Route path="/support/guest" element={<GuestSupportPage />} />
          {/* «Показывать тарифы гостям»: the anonymous catalogue for a visitor
              who has not signed in; off, it sends them to sign in. */}
          <Route path="/tariffs" element={<PublicTariffsPage />} />
          {/* Where an "add to app" link lands after leaving a Telegram Mini App.
              Public because it opens in a browser that has none of Telegram's
              cookies; it opens only a link the public catalog vouches for,
              around a subscription this cabinet signed. */}
          <Route path="/connect/open" element={<ConnectOpenPage />} />
          {/* Where the Mini App's «Открыть в браузере» lands with a one-time
              key: public for the same reason as `/connect/open`. It spends
              the key through the home page, or — inside Telegram's in-app
              browser on Android — hands it on to the default browser. */}
          <Route path="/auth/open" element={<AuthOpenPage />} />

          {/* Protected shell */}
          <Route element={<StealthLayout />}>
            <Route path="/extensions/:tabId" element={<ExtensionTabs page />} />
            <Route path="/dashboard" element={<DashboardPage />} />
            {/* «Кабинет» in the bot: signed in and past «Канал обязателен»
                like every Mini App page, then out to the phone's browser. */}
            <Route path="/open-in-browser" element={<OpenInBrowserPage />} />
            <Route path="/subscription" element={<SubscriptionPage />} />
            <Route path="/subscription/devices" element={<DevicesPage />} />
            <Route path="/subscription/connect" element={<ConnectPage />} />
            <Route path="/partner" element={<PartnerPage />} />
            <Route path="/plans" element={<PlansPage />} />
            <Route path="/purchase" element={<PurchasePage />} />
            <Route path="/renew" element={<RenewalPage />} />
            <Route path="/upgrade" element={<UpgradePage />} />
            <Route path="/addons" element={<AddOnsPage />} />
            <Route path="/activity" element={<ActivityPage />} />
            <Route path="/promo" element={<PromoPage />} />
            <Route path="/referrals" element={<ReferralsPage />} />
            <Route path="/referrals/exchange" element={<PointsExchangePage />} />
            <Route path="/wheel" element={<WheelPage />} />
            <Route path="/events" element={<EventsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/settings/privacy" element={<PrivacyPage />} />
            <Route path="/settings/notifications" element={<NotificationsSettingsPage />} />
            <Route path="/settings/notifications/feed" element={<NotificationsFeedPage />} />
            <Route path="/settings/notifications/settings" element={<NotificationsPrefsPage />} />
            <Route path="/settings/transactions" element={<TransactionsPage />} />
            <Route path="/settings/payment-methods" element={<PaymentMethodsPage />} />
            <Route path="/settings/add-ons" element={<MyAddOnsPage />} />
            <Route path="/settings/faq" element={<FaqPage />} />
            <Route path="/settings/promocodes" element={<PromocodesSettingsPage />} />
            <Route path="/support" element={<SupportPage />} />
            {/* The separate AI chat is gone (16.10.2026): the assistant answers in
                the tickets. An old link or bookmark lands on them. */}
            <Route path="/support/ai" element={<Navigate to="/support" replace />} />
          </Route>

          {/* Unknown paths fall through to the web home which routes the
              user to /sign-in or /dashboard depending on cookie state. */}
          {/* KEYED, so it is a page of its own. Without the key React keeps the
              `/` route's instance when a navigation lands here — same component,
              same place — and the page, which decides once per mount, sat on its
              splash: a bot sign-in link to a path with no route went `/` →
              sign-in → here and never moved again. */}
          <Route path="*" element={<WebHomePage key="catch-all" />} />
        </Routes>
        </MagicLinkHandoff>
      </ChannelGate>
      </LaunchAccountGate>
    </Suspense>
  );
}
