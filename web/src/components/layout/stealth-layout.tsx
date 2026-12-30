import { NavAvailability } from "@/features/activity/nav-availability";
/**
 * StealthLayout
 * ─────────────
 * Authenticated shell rendered behind every protected route. Composes:
 *   1. a branded background (`<NetworkBg>`),
 *   2. a scrollable main region containing the route's element wrapped in a
 *      synchronous `<PageTransition>` shell,
 *   3. the bottom navigation pill anchored above the safe-area inset.
 *
 * Session gate: we redirect to `/bootstrap` when no session is found, which
 * keeps the protected routes behind a single guard instead of every page
 * checking on its own.
 */

import { SessionUnavailable } from "@/features/auth/session-unavailable";
import { Placements } from '@/features/extensions/placements';
import { useEffect, useMemo, useRef } from "react";
import { Navigate, Outlet, useLocation } from "react-router";
import { useQuery } from "@tanstack/react-query";

import { PolicyWaitNote } from "@/components/policy-wait-note";
import { BottomNav } from "@/components/layout/bottom-nav";
import { BOTTOM_NAV_CONTENT_INSET } from "@/components/layout/bottom-nav-metrics";
import { SideNav } from "@/components/layout/side-nav";
import { PageTransition } from "@/components/layout/page-transition";
import { MAIN_CONTENT_ID, SkipToContentLink } from "@/components/layout/skip-to-content-link";
import { RouteContentBoundary } from "@/components/layout/route-content-boundary";
import { AppBackground } from "@/components/layout/app-background";
import { NetworkBg } from "@/components/ui/network-bg";
import { OnboardingTourProvider } from "@/features/onboarding/onboarding-tour-controller";
import { useBranding } from "@/lib/branding-provider";
// The operator's «Часовой пояс» for every subscription date the pages print.
import { OperatorTimeZoneProvider } from "@/lib/operator-time-zone-provider";
import { useIsDesktop } from "@/hooks/use-is-desktop";
import { isStandalonePwa } from "@/hooks/use-install-prompt";
import { useAppBadge } from "@/hooks/use-app-badge";
import { useSession } from "@/hooks/use-session";
import { useUserRealtime } from "@/hooks/use-user-realtime";
import { reportSurface } from "@/lib/api-client";
import { HintController } from "@/features/hints/hint-controller";
import { platformPolicyQueryOptions } from "@/lib/platform-policy-query";
import { ensurePushSubscription } from "@/lib/push";
import { isPushResyncFresh, pushResyncAccountKey, rememberPushResync } from "@/lib/push-resync-marker";
import { nextDestinationQuery } from "@/lib/next-destination";
import { connectHelpReturnPath } from "@/features/dashboard/connect-help";
import { useServiceWorkerNavigate } from "@/lib/sw-navigate";
import { readTelegramLaunchInitData } from "@/lib/telegram-launch-params";
import { resolveAppBackgroundKind } from "@/types/branding";
import { usePageBackdropStore } from "@/stores/page-backdrop.store";

type Surface = "tma" | "pwa" | "browser";
type FormFactor = "mobile" | "tablet" | "desktop";
type Os = "ios" | "android" | "windows" | "macos" | "linux" | "other";

/**
 * True when running inside a Telegram Mini App (launch `initData` present).
 *
 * Read off the launch parameters, NOT out of the bridge. `initData` IS
 * `tgWebAppData`: Telegram writes it into the launch document's URL from the
 * first byte, and `readTelegramLaunchInitData()` also restores it from the
 * in-memory capture and the SDK's session mirror — which this call NEEDS,
 * because every cabinet route is reached by a react-router navigation and that
 * drops the fragment.
 *
 * The bridge cannot be the source here. `window.Telegram` exists only after
 * ~100 KB has been fetched from `telegram.org/js/telegram-web-app.js`, and this
 * product sells VPN: the customer who taps the bot's button has no VPN yet, so
 * telegram.org is precisely the host their network blocks. Asking the bridge
 * recorded every one of those genuine Mini App launches as `browser` (or
 * `pwa`) — the usage analytics labelled the exact population hurt by the launch
 * defects as web visitors, which is a large part of why nobody spotted them.
 * A detector that is wrong only on the broken networks reports the product as
 * healthy precisely when it is not.
 *
 * `c087865` removed this pattern from the entry routes and `claim-page.tsx`
 * followed; this file was missed both times. It is the same rule as
 * `telegram-launch.ts`: URL and mirror first, bridge only as the fallback for
 * a launch shape the URL never carried (an embedder that hands the payload
 * straight to the bridge).
 */
function detectTma(): boolean {
  if (typeof window === "undefined") return false;
  if (readTelegramLaunchInitData() !== null) return true;
  const initData = window.Telegram?.WebApp?.initData;
  return typeof initData === "string" && initData.length > 0;
}

/** Detect the host OS from the UA for usage analytics. */
function detectOs(): Os {
  if (typeof navigator === "undefined") return "other";
  const ua = navigator.userAgent || "";
  if (/android/i.test(ua)) return "android";
  if (
    /iphone|ipad|ipod/i.test(ua) ||
    (/macintosh/i.test(ua) && (navigator.maxTouchPoints ?? 0) > 1)
  ) {
    return "ios";
  }
  if (/windows/i.test(ua)) return "windows";
  if (/macintosh|mac os x/i.test(ua)) return "macos";
  if (/linux/i.test(ua)) return "linux";
  return "other";
}

/** Detect the device form factor from the UA. */
function detectFormFactor(): FormFactor {
  if (typeof navigator === "undefined") return "desktop";
  const ua = navigator.userAgent || "";
  const isTablet =
    /ipad/i.test(ua) ||
    (/macintosh/i.test(ua) && (navigator.maxTouchPoints ?? 0) > 1) ||
    (/android/i.test(ua) && !/mobile/i.test(ua));
  if (isTablet) return "tablet";
  if (/mobile|iphone|ipod|android.+mobile/i.test(ua)) return "mobile";
  return "desktop";
}

const SURFACE_REPORTED_KEY = "reiwa_surface_reported";

/**
 * The shell's own spinner, on the operator's launch background. `policyWait`:
 * the wait is for the access mode (the claim gate below), and one that goes on
 * says why (`PolicyWaitNote`).
 */
function ShellLoading({ policyWait = false }: { readonly policyWait?: boolean } = {}) {
  return (
    <div
      className="relative flex h-dvh flex-col items-center justify-center gap-4 overflow-hidden"
      data-testid="shell-loading"
      style={{
        backgroundColor:
          "var(--bootstrap-app-background-color, var(--brand-bg-primary))",
        backgroundImage: "var(--bootstrap-app-background-image, none)",
        backgroundSize: "var(--bootstrap-app-background-size, auto)",
        backgroundBlendMode:
          "var(--bootstrap-app-background-blend, normal)",
        backgroundPosition: "center",
        backgroundRepeat: "repeat",
      }}
    >
      <div
        className="relative z-10 size-8 animate-spin rounded-full border-2 border-t-transparent"
        style={{ borderColor: "var(--brand-ink)", borderTopColor: "transparent" }}
      />
      {policyWait && (
        <div className="relative z-10">
          <PolicyWaitNote />
        </div>
      )}
    </div>
  );
}

export default function StealthLayout() {
  const { session, isLoading, error: sessionError } = useSession();
  // Session refreshes preserve drafts. A different subscriber must get a
  // fresh outlet and fresh extension state, including any private blob URLs.
  const accountKey = pushResyncAccountKey(session);
  // The number on the home-screen icon, kept in step while the app is open.
  // Mounted HERE rather than on the dashboard: the subscriber reads their
  // notifications from wherever they happen to be, and an icon that only
  // corrects itself on one screen is an icon that lies on the other four.
  useAppBadge();
  const { branding } = useBranding();
  const isDesktop = useIsDesktop();
  const location = useLocation();
  /**
   * The ground the current route asked the shell to paint, or nothing.
   *
   * Nothing is the ordinary case: every route but the connect screen leaves
   * this alone and `<main>` keeps the cabinet's own appearance, exactly as
   * before. See `page-backdrop.store.ts` for why a route cannot do this itself.
   */
  const backdrop = usePageBackdropStore((state) => state.backdrop);
  const backdropStyle = useMemo(
    () =>
      backdrop === null
        ? undefined
        : {
            ...(backdrop.backgroundColor === null
              ? {}
              : { backgroundColor: backdrop.backgroundColor }),
            ...(backdrop.backgroundImage === null
              ? {}
              : { backgroundImage: backdrop.backgroundImage }),
          },
    [backdrop],
  );
  // Telemetry only needs the display mode, so read it directly rather than
  // calling `useInstallPrompt()` for one field of four.
  //
  // This used to say "do not mount the install-prompt listener here, Chromium
  // warns about a deferred `beforeinstallprompt` with no install CTA on screen".
  // That trade is no longer this component's to make: the listener now lives at
  // module scope in `main.tsx` and runs on every load anyway, because the event
  // fires once and never waits for a route change (see
  // `lib/install-prompt-capture.ts`). `isStandalonePwa()` is still the right
  // call here — it reads the display mode and captures nothing.
  const isStandalone = isStandalonePwa();

  // Whether the operator requires Telegram users to set a web login/password
  // before entering the cabinet.
  //
  // A policy that was READ without the field keeps reading as FALSE — see
  // `?? false` below — so a Telegram-authenticated user is let straight into
  // the cabinet rather than held at the claim screen. That is deliberate
  // (`c1072d2` flipped it from `?? true`): a signed Mini App launch already is
  // a credential, and the failure it avoids is stranding a Telegram-first user
  // on a form they cannot complete.
  //
  // A policy that could NOT be read is another matter (the owner's rule of
  // 24.09.2026). `/platform-policy` used to answer `{}` on any upstream error,
  // indistinguishable from an operator who turned the gate off; it now answers
  // 503 when nothing is known, and the query keeps asking on its own
  // (`lib/platform-policy-query.ts`). Until it answers, the shell waits — but
  // only for the one user the gate decides about: a Telegram user without a
  // finished web login. Everyone else's way in does not depend on it.
  const { data: platformPolicy } = useQuery(platformPolicyQueryOptions);

  // Report the usage surface (tma/pwa/browser) + form factor + os once per
  // browser session. Installed-PWA sessions get upgraded to the 30-day window
  // server-side; everything feeds the admin usage analytics. Guarded by
  // sessionStorage so we report at most once per tab session.
  useEffect(() => {
    if (!session) return;
    try {
      if (sessionStorage.getItem(SURFACE_REPORTED_KEY) === "1") return;
      sessionStorage.setItem(SURFACE_REPORTED_KEY, "1");
    } catch {
      // sessionStorage unavailable (private mode) — fall through and report;
      // worst case it's one extra request, never a crash.
    }
    const surface: Surface = detectTma() ? "tma" : isStandalone ? "pwa" : "browser";
    void reportSurface({ surface, formFactor: detectFormFactor(), os: detectOs() });
  }, [session, isStandalone]);

  // The same three probes the surface report above uses, kept as ONE value so
  // there is no second detector to drift from the first. Null until the session
  // resolves: a hint fetched for nobody would be discarded, and asking costs a
  // round trip.
  const hintAudience = useMemo(
    () =>
      session
        ? {
            surface: (detectTma() ? "tma" : isStandalone ? "pwa" : "browser") as Surface,
            formFactor: detectFormFactor(),
          }
        : null,
    [session, isStandalone],
  );

  /**
   * A heal that is already running.
   *
   * The effect below depends on `session`, whose object IDENTITY changes every
   * time the `["session"]` query is invalidated — `subscription.created`,
   * `payment.completed`, `referral.reward_issued` all do that, and a purchase
   * fires more than one within seconds. The marker is only written on success,
   * so nothing else stops two runs overlapping: two `subscribe()` calls and two
   * POSTs against the same per-IP budget every customer behind one NAT shares.
   * A ref is enough — this is one tab, not one cluster.
   */
  const healingPush = useRef(false);

  // Heal a rotated / pruned web-push subscription (no prompt; only when
  // permission is already granted). Repairs the "push silently stops arriving"
  // drift after VAPID rotation or a server-side 410 cleanup.
  useEffect(() => {
    if (!session) return;
    if (healingPush.current) return;
    // BOUNDED IN TIME, not "once per tab". `sessionStorage` outlives reloads
    // and `location.replace`, so the old `"1"` meant a pinned tab that healed
    // at nine in the morning would never try again — including after the
    // service worker rotated the subscription, POSTed it into a lapsed session
    // and got a 401. `push-resync-marker.ts` carries the full reasoning; the
    // short version is that a wrong "done" now expires, and the worker can also
    // retire it outright the moment it knows better.
    // AND SCOPED TO THE ACCOUNT. The endpoint is the browser's, the row is an
    // account's, and only a heal binds them — so a marker left by whoever was
    // signed in before must not answer for whoever is signed in now.
    const accountKey = pushResyncAccountKey(session);
    if (isPushResyncFresh(accountKey)) return;
    healingPush.current = true;
    // MARKED DONE ONLY ONCE IT IS DONE. The marker used to be written before
    // the call, so an attempt that failed for any reason — a 429 from the
    // per-IP budget every customer behind one NAT shares, a 503 while the BFF
    // has no upstream, a 500 on a blip — burned the tab's only attempt.
    //
    // That asymmetry ran the wrong way for the very bug this line exists to
    // fix: an installed PWA gets a fresh session store on every launch and so
    // retries constantly, while a browser tab a customer keeps pinned for
    // weeks got exactly one try. Retrying on the next session change is
    // bounded and cheap.
    // `await` rather than `.then`, so a caller that hands back nothing — a
    // stub in a test, an older build of this module — simply reads as "not
    // healed" instead of throwing out of an effect and taking the shell with
    // it. That is not hypothetical: `.then` on a mocked `undefined` broke
    // five unrelated suites the moment this line was written.
    void (async () => {
      try {
        const healed = await ensurePushSubscription();
        if (healed === true) rememberPushResync(accountKey);
      } finally {
        // Released whatever happened, so the NEXT session change may retry.
        // The marker, not this flag, is what stops a successful heal repeating.
        healingPush.current = false;
      }
    })();
  }, [session]);

  // Which of the two background renderers this shell mounts.
  //
  // `none` is the BUILT-IN background — `<NetworkBg>` — and it is the default.
  // It is not "no background": the operator who picks it gets the brand-tinted
  // glows, dot grid and diagonals this cabinet has always drawn. The mode that
  // really means "just the flat colour" is `plain`, which `<AppBackground>`
  // renders by drawing nothing over `--brand-bg-primary`.
  //
  // Anything this build does not recognise resolves to `none` as well
  // (`resolveAppBackgroundKind`), so a panel released ahead of this cabinet
  // degrades to the familiar default instead of a blank shell.
  const appBackgroundKind = resolveAppBackgroundKind(branding.appBackground?.kind);
  const hasAppBackground =
    branding.appBackground !== undefined && appBackgroundKind !== "none";

  // Subscribe to per-user realtime events while the session is open.
  // The hook is a no-op until `isAuthenticated` becomes true, and tears
  // down its EventSource on unmount.
  useUserRealtime();

  // A push clicked while this window is open: the service worker focuses it and
  // posts the destination, and this routes there (`lib/sw-navigate.ts`). Here,
  // above every early return, because hooks must not be conditional and the
  // shell is what every push destination renders inside.
  useServiceWorkerNavigate();

  if (sessionError) return <SessionUnavailable />;
  if (isLoading) {
    return <ShellLoading />;
  }

  // Preserve the intended destination across the bootstrap/auth handshake AND
  // across the credential gates below, so a Mini App deep-link (e.g. the expiry
  // notification's "Продлить" button → `${miniAppUrl}/renew`) lands the user on
  // the right page instead of dumping them on /dashboard.
  //
  // The gates are the half this used to miss. A first-time Telegram user taps
  // «Продлить», authenticates, is sent to /claim to pick a login — and /claim
  // finished on /dashboard, because the `next` built here was handed to
  // /bootstrap and to nothing else. `/renew` was reachable only if they went
  // looking for it.
  //
  // `/` and `/dashboard` are where every sign-in ends anyway, so a `next`
  // naming them is noise — EXCEPT the connect-help deep link,
  // `/dashboard?connect=help[&subscriptionId=…]`. The push, the bot's
  // «Подключить» and the pop-up all land there, and somebody who must sign in
  // first — a Mini App opened without the cabinet's cookie, the bot's button
  // opened in a browser — has to come back to it, not to a plain dashboard
  // that no longer knows which subscription needed help. Rebuilt from its two
  // parameters and validated like every other `next`.
  const intended = `${location.pathname}${location.search}`;
  const connectHelpReturn = connectHelpReturnPath(location.pathname, location.search);
  const next =
    connectHelpReturn !== null
      ? nextDestinationQuery(connectHelpReturn)
      : location.pathname !== "/" && location.pathname !== "/dashboard"
        ? nextDestinationQuery(intended)
        : "";

  if (!session) {
    return <Navigate to={`/bootstrap${next}`} replace />;
  }

  // In a Telegram webview the session here IS the account that opened the Mini
  // App: another Telegram account's is switched for it above the channel gate,
  // before this shell or the claim gate below can draw (`LaunchAccountGate` in
  // `App.tsx`).

  // A signed Telegram Mini App launch already is an authentication credential.
  // Auto-login is the default; an operator may explicitly enable the extra
  // web-login/password setup gate in Rezeis if their policy requires it.
  // Web-first accounts keep the normal credential flow.
  const requireTelegramWebCredentials = platformPolicy?.requireTelegramWebCredentials ?? false;
  const hasTelegramCredential =
    session.telegramId != null && String(session.telegramId).trim().length > 0;
  const skipCredentialSetup = hasTelegramCredential && !requireTelegramWebCredentials;

  // The two gates below decide from the policy only for a Telegram user whose
  // web login is not finished. For that user, a policy not known yet is not
  // "gate off": wait for it (the query asks again on its own, 3 s → 30 s).
  const webLoginUnfinished =
    session.webAccount === null || (session.webAccount != null && !session.webAccount.login);
  if (platformPolicy === undefined && hasTelegramCredential && webLoginUnfinished) {
    return <ShellLoading policyWait />;
  }

  // Mandatory claim gate (Property 1): a Telegram-first user authenticated into
  // a WebSession but with no `WebAccount` (explicit `null` from the session
  // probe) must set login + password before reaching any cabinet page. We only
  // gate on an explicit `null` — an absent/`undefined` field means the probe
  // degraded and we must not lock out an already-claimed user.
  if (session.webAccount === null && !skipCredentialSetup) {
    return <Navigate to={`/claim${next}`} replace />;
  }

  // External-auth registration gate: a user who signed up via a social provider
  // has a shell `WebAccount` (email attached) but no `login` yet. Login +
  // password stay mandatory, so force finish-setup before any cabinet route.
  if (session.webAccount && !session.webAccount.login && !skipCredentialSetup) {
    return <Navigate to={`/finish-setup${next}`} replace />;
  }

  // Temp-password users (admin-issued reset) must set a new password before
  // they can use anything. The session carries the flag from the WebAccount;
  // block every protected route until it's cleared.
  if (session.webAccount?.requiresPasswordChange) {
    return <Navigate to={`/change-password${next}`} replace />;
  }

  // NO FIRST-RUN REDIRECT HERE, deliberately. The four-step «Знакомство» page
  // stood in this shell's way for a customer whose session said
  // `onboardingCompleted === false` — which is EXACTLY the customer the
  // dashboard's spotlight tour auto-starts for (`onboarding-tour-policy.ts`).
  // And the page marked that same flag on «Готово»/«Пропустить», so the tour
  // could never start at all: whoever activated the trial was sent to
  // `/onboarding`, finished it, and the flag the tour reads was already set.
  // First run goes to the dashboard, as before, and the tour there is the
  // first welcome. The page stays reachable, by hand only, from Settings
  // (`features/settings/settings-page.tsx`), and it no longer writes the
  // tour's flag.

  if (isDesktop) {
    // Desktop shell: persistent left sidebar + a wider, centred content
    // column. Same routes/pages as mobile — only the chrome differs.
    return (
      <OperatorTimeZoneProvider>
      <OnboardingTourProvider>
        <div className="cabinet-viewport relative flex h-dvh w-full overflow-hidden bg-(--brand-bg-primary) text-foreground">
          {/* First in the tab order, ahead of the sidebar it lets a keyboard
              user skip (`skip-to-content-link.tsx`). */}
          <SkipToContentLink />
          {hasAppBackground ? <AppBackground /> : <NetworkBg />}
          {/* IN FLOW, unlike the mobile branch below, and deliberately so:
              this shell is a flex ROW and the sidebar is a column of it, so
              the space it takes is the layout rather than a band of dead
              background. There is no floating pill here to free it from.
              The tour anchor follows the same rule as mobile — it sits on
              the element the spotlight should ring, and here that element
              is this slot, which hugs `<SideNav>` exactly. */}
          <div className="relative z-20 shrink-0" data-tour="bottom-nav">
            <NavAvailability><SideNav /></NavAvailability>
          </div>
          {/* The ground a route asked for, on `<main>` rather than inside the
              column. A concept painted in the column is a themed rectangle
              floating in the cabinet's own black with a seam down each side —
              "что за обрубки по бокам". `<main>` is a SIBLING of the sidebar,
              so this reaches the edges of the page and stops where the
              navigation begins; the sidebar keeps the cabinet's appearance
              because nothing here can reach it. */}
          {/* No z-index, deliberately — see the note on the mobile `<main>`
              below: it made `<main>` a stacking context that every route
              overlay lost to the floating navigation from. */}
          {/* Keep the same keyed route containers as the narrow layout.
              Changing navigation must not remount an in-flight subscription
              or replay a creation when a tablet rotates. */}
          <div key="route-shell" className="contents">
            <main
              className="scroll-area relative flex-1 overflow-x-hidden overflow-y-auto"
              id={MAIN_CONTENT_ID}
              tabIndex={-1}
              style={backdropStyle}
            >
              <PageRail colour={backdrop?.rail ?? null} />
              <PageTransition path={location.pathname} wide>
                <RouteContentBoundary key={accountKey}>
                  <Placements path={location.pathname}><Outlet /></Placements>
                </RouteContentBoundary>
              </PageTransition>
            </main>
          </div>
        </div>
        <HintController audience={hintAudience} />
      </OnboardingTourProvider>
      </OperatorTimeZoneProvider>
    );
  }

  return (
    <OperatorTimeZoneProvider>
    <OnboardingTourProvider>
      {/* Full-viewport branded backdrop; the cabinet itself lives in a
          phone-width column centered on desktop (see .app-shell). */}
      <div className="cabinet-viewport relative flex h-dvh w-full justify-center overflow-hidden bg-(--brand-bg-primary) text-foreground">
        {/* First in the tab order, ahead of everything the shell draws
            (`skip-to-content-link.tsx`). */}
        <SkipToContentLink />
        {hasAppBackground ? <AppBackground /> : <NetworkBg />}

        <div key="route-shell" className="app-shell z-10 flex flex-col overflow-hidden">
          {/* Scrollable main content; route changes render synchronously.

              The bottom padding is the room the floating navigation would
              otherwise have taken as a row of its own. It is the pill's own
              height plus the home indicator, computed in one place
              (`bottom-nav-metrics.ts`) so a resize of the pill cannot drift
              from the room kept for it.

              What it does is SIZE the scroller, and that alone: a page that
              fits stops above the capsule because of it. A page that does not
              fit overflows `<PageTransition>` and runs straight past this
              padding — the trailing box further down is the other half, and
              the reason that page still ends above the capsule too. */}
          {/* NO z-index ON `<main>`, and that is load-bearing rather than an
              omission.

              It carried `z-10`, which made it a STACKING CONTEXT — and the
              floating navigation is its `z-20` sibling. Every z-index a route
              wrote was therefore scoped inside a context that lost to the pill:
              a modal at `z-50` inside `<main>` competed as `z-10` against the
              navigation's `z-20` and was painted under it, whatever number it
              chose. Five hand-rolled overlays were caught by it — the connect
              screen's QR sheet, the servers sheet, both wheel sheets and the
              media viewer — with the pill drawn lit and clickable across the
              scrim, over their own buttons. Reported on the QR sheet.

              Nothing is lost by removing it: the background sits OUTSIDE
              `.app-shell`, which carries `z-10` of its own, so the shell is
              already above it and `<main>` never needed a second one. Ordinary
              page content stays under the pill because it is at `z-10` or
              below; only an overlay that deliberately asks for more now wins.

              `relative` stays — `PageRail` and the route grounds position
              against it. */}
          <main
            className="scroll-area relative flex-1 overflow-x-hidden overflow-y-auto"
            id={MAIN_CONTENT_ID}
            tabIndex={-1}
            style={{
              // A route's own ground, if it asked for one. It stops at the
              // capsule for the same reason it stops at the sidebar on a
              // desktop: the navigation is not inside `<main>`.
              ...backdropStyle,
              paddingBottom: BOTTOM_NAV_CONTENT_INSET,
              // The same length again, as the scrollport's "keep this clear"
              // margin. The browser scrolls a focused field into view by
              // aligning it with the nearest scrollport EDGE, and this
              // scrollport now runs underneath the capsule: measured in
              // Chrome, an input near the foot of a long page (the new-ticket
              // form, the promo field) came to rest flush with the bottom of
              // the scroller with the whole pill on top of it. With the
              // padding declared here it stops exactly at the capsule's top
              // edge instead. The row layout never needed this: its scrollport
              // ended where the navigation began.
              scrollPaddingBottom: BOTTOM_NAV_CONTENT_INSET,
            }}
          >
            <PageRail colour={backdrop?.rail ?? null} />
            <PageTransition path={location.pathname}>
              <RouteContentBoundary key={accountKey}>
                <Placements path={location.pathname}><Outlet /></Placements>
              </RouteContentBoundary>
              {/* The pill's room, a SECOND time, and not a duplicate of the
                  scroller's padding above — the other half of the same
                  reservation.

                  A scroll container puts its bottom padding after its own
                  CONTENT box. `<PageTransition>` is `h-full`, a FIXED height,
                  and every page taller than the screen overflows it — so that
                  padding lands at the fold, not after the page. Measured in
                  Chrome on this exact box tree: a long page ended 40px above
                  the floor while the capsule needs 78 plus the home indicator,
                  which put the last row of /settings, /plans and the devices
                  list — buttons included — permanently under the glass, with
                  no scroll left to reach it. The old layout could not have
                  this defect: the navigation was a row, so the scroller simply
                  ended above it.

                  Only a box in the PAGE's own flow follows that overflow, so
                  the room is taken here as well. It costs a page that FITS
                  nothing: this box lands inside the padding the scroller has
                  already reserved, so the chat and the centred screens neither
                  scroll nor move (verified — their scroll range stays 0). */}
              <div
                aria-hidden
                data-bottom-nav-room
                style={{ height: BOTTOM_NAV_CONTENT_INSET }}
              />
            </PageTransition>
          </main>

          {/* Bottom navigation — a floating pill, and nothing else.

              This slot is OUT OF FLOW (`.bottom-nav-floating`). As an
              in-flow `shrink-0` child of this flex column it cut itself a
              full-width row: the scroller ended above it and the last ~78px
              of the screen were bare app background from edge to edge, with
              the `w-fit` capsule floating in the middle of it. That band is
              the "footer around the navbar" — no file paints it, it is
              reserved space, which is why the earlier removal of the veil's
              bottom ramp (`app-background-contrast.ts`) did not end it.

              The tour anchor moved onto the capsule itself, inside
              `<BottomNav>`: this slot now spans the width of the screen, and
              `SpotlightOverlay` rings whatever `[data-tour="bottom-nav"]`
              measures. Left here it would ring the whole width. */}
          <div className="bottom-nav-floating z-20">
            <NavAvailability><BottomNav /></NavAvailability>
          </div>
        </div>
      </div>
      <HintController audience={hintAudience} />
    </OnboardingTourProvider>
    </OperatorTimeZoneProvider>
  );
}

/**
 * The concept's 4px accent rail, down the left edge of the content area.
 *
 * `sticky` rather than `absolute`: an absolutely positioned child of a scroll
 * container is laid out against its padding box, so it scrolls away and a long
 * page loses the rail below the fold. Sticky pins it to the top of the
 * scrollport and the negative margin gives it back the line it would otherwise
 * take, so it costs the page no height.
 *
 * It sits at the left edge of `<main>`, which on a desktop is where the sidebar
 * ends — the concept draws it at the edge of the screen, and in the cabinet the
 * screen starts there.
 */
function PageRail({ colour }: { colour: string | null }) {
  if (colour === null) return null;
  return (
    <span
      aria-hidden="true"
      data-page-rail=""
      className="pointer-events-none sticky top-0 left-0 z-10 -mb-[100dvh] block h-[100dvh] w-1"
      style={{ background: colour }}
    />
  );
}
