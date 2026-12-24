/**
 * Shared axios instance for the SPA.
 *
 * Wave 5 split the per-domain functions into namespace files under
 * `lib/api-client/`. They all consume this single transport so:
 *   - the session cookie is sent on every request (`withCredentials`)
 *   - the response interceptor catches 401 globally and bounces to
 *     `/sign-in` (outside the public pages and the benign paths below)
 *   - a fresh `x-request-id` is attached to every outbound call so the
 *     reiwa API and rezeis-admin can correlate logs end-to-end (Wave 4
 *     installed the server side; this is the SPA half).
 *
 * Components must depend on the namespace functions (`auth.login(...)`,
 * `payments.createCheckout(...)`) rather than the raw `apiClient`. The
 * legacy free-function exports in `../api-client.ts` re-export through
 * here for back-compat until Wave 6 removes them.
 */
import axios from "axios";

import { isTelegramMiniAppSurface } from "@/lib/telegram-launch-params";

export const apiClient = axios.create({
  baseURL: "/api/v1",
  withCredentials: true, // send reiwa_session cookie automatically
  timeout: 30_000,
  headers: { "Content-Type": "application/json" },
});

// ── Request-id propagation ────────────────────────────────────────────────────
// Generate a fresh UUID v4 per outgoing request and attach it as
// `x-request-id`. The reiwa API echoes it back; the SPA can then
// surface the id in error toasts / bug reports so on-call has a single
// trace key spanning browser → reiwa-api → rezeis-admin.
//
// `crypto.randomUUID()` is available in every browser TanStack Query
// supports (Chrome 92+, Safari 15.4+, Firefox 95+) and in Node 19+.
apiClient.interceptors.request.use((config) => {
  if (!config.headers["x-request-id"]) {
    const id =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `web-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    config.headers["x-request-id"] = id;
  }
  return config;
});

// ── Response interceptor — handle session expiry ──────────────────────────────
//
// A 401 means "not authenticated". For most protected endpoints that's a
// real session expiry and we want to bounce the user to sign-in. But a few
// 401s are *expected* and the calling code already handles them:
//
//   - `GET /session`        — the unauthenticated session probe. `useSession`
//                             / WebHomePage catch this and route to /sign-in
//                             themselves. Hard-redirecting here races their
//                             catch and (because /bootstrap re-probes /session)
//                             creates a full-page reload loop that hammers the
//                             rate limiter into 429s.
//   - `/auth/*`             — login / register / recover / status. Their 401s
//                             are credential feedback for the form, not a
//                             session expiry.
//
// We also never redirect when the user is already sitting on a public / auth
// page, and we guard against firing more than once.
const PUBLIC_PATHS = [
  "/",
  "/sign-in",
  "/login",
  "/register",
  "/recover",
  "/bootstrap",
  "/tma",
  "/payment-return",
  "/support/guest",
  // The page an "add to app" link opens in a browser after leaving a Telegram
  // Mini App. It has no session by construction, and a 401 from anything else
  // on the page must not replace the one button the subscriber came for.
  "/connect/open",
  // Where «Открыть в браузере» lands from the Mini App with a one-time key.
  // A browser with no session yet, by construction — the key is what makes one.
  "/auth/open",
];

// `/advertising/click` is fire-and-forget analytics behind a session guard: a
// stale session must not turn it into a hard bounce to /sign-in out from under a
// user who is reading their dashboard. Only the click path — a 401 on the other
// /advertising/* endpoints is a real signed-out state worth redirecting on.
const BENIGN_401_PATHS = [
  "/session",
  "/auth/",
  "/advertising/click",
  // Hints, for the same reason `/advertising/click` is here: fire-and-forget
  // calls behind a session guard. `/hints/next` runs on every cabinet entry and
  // `/hints/closed` runs while the customer is reading the modal, so a session
  // blip on the least important request on the page would otherwise replace the
  // whole document with the sign-in screen and discard whatever they were
  // doing. The route's own "failures are silent" contract is enforced in the
  // handler; a 401 never reaches it.
  "/hints/",
  "/me/extension-placements/",
  "/me/extension-tabs",
  // The Telegram Mini App's channel gate (`GET /channel-gate`,
  // `POST /channel-gate/check`), and not for the hints' reason. A bounce from
  // here lands a Mini App user on a password form they have never had, and this
  // interceptor runs before the gate can do better. The gate handles the 401
  // itself (`channel-gate.tsx`): on the FIRST check it lets the user in, on a
  // RE-CHECK it keeps the wall up — that user was already found not subscribed —
  // and either way it refreshes the session query, so a session that really
  // died goes back through `/bootstrap` to a fresh Telegram sign-in. A cabinet
  // request that really lost its session still bounces, exactly as before.
  "/channel-gate",
];

let redirectingToSignIn = false;

function isBenign401(url: string | undefined): boolean {
  if (!url) return false;
  return BENIGN_401_PATHS.some((p) => url === p || url.startsWith(p));
}

function onPublicPage(): boolean {
  if (typeof window === "undefined") return false;
  const path = window.location.pathname;
  return PUBLIC_PATHS.some((p) => (p === "/" ? path === "/" : path.startsWith(p)));
}

/**
 * Where a session that died mid-use sends the user. In a browser, the sign-in
 * form. Inside the Telegram Mini App, `/bootstrap`: it re-reads the launch's
 * Telegram credential and opens a fresh session with no password asked — the
 * sign-in form there is a password form for a user who may never have had one.
 * A Mini App session ends this way when the account's password changes or
 * «Выйти на всех устройствах» is pressed somewhere else.
 */
function signedOutDestination(): string {
  try {
    return isTelegramMiniAppSurface() ? "/bootstrap" : "/sign-in";
  } catch {
    // Whatever this document cannot tell about itself, the bounce still happens.
    return "/sign-in";
  }
}

/**
 * Leaves this page for sign-in (inside the Mini App, `/bootstrap`) — for a page
 * whose request answered a 401 this interceptor deliberately leaves to the page:
 * a session ended by the fresh check before `/auth/change-password`
 * (`SESSION_REVOKED`, `lib/session-check.ts`).
 */
export function leaveForSignIn(): void {
  if (redirectingToSignIn) return;
  redirectingToSignIn = true;
  window.location.replace(signedOutDestination());
}

apiClient.interceptors.response.use(
  (res) => res,
  (error) => {
    if (error.response?.status === 401) {
      const reqUrl = error.config?.url as string | undefined;
      // Let the caller handle expected probe/auth 401s, and don't bounce
      // a user who's already on a public page (prevents the reload loop).
      if (!isBenign401(reqUrl) && !onPublicPage() && !redirectingToSignIn) {
        redirectingToSignIn = true;
        window.location.replace(signedOutDestination());
      }
    }
    return Promise.reject(error);
  },
);
