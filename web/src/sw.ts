/// <reference lib="webworker" />
import { addRoute as addPrecacheRoute, cleanupOutdatedCaches, precache } from 'workbox-precaching'
import { registerRoute, Route, setCatchHandler } from 'workbox-routing'
import { CacheFirst, NetworkFirst, StaleWhileRevalidate } from 'workbox-strategies'
import { ExpirationPlugin } from 'workbox-expiration'
import { CacheableResponsePlugin } from 'workbox-cacheable-response'
import { apiCacheKey, isCacheableApiPath, isVersionedConfigRead } from './sw-cache-policy'
// Both modules are dependency-free by design — see the note at the top of
// `push-key-match.ts`. `lib/push.ts` itself is NOT reachable from here: it
// imports the SPA API client (axios, i18n, `window`), none of which exists in a
// worker, and this bundle is produced by a separate `injectManifest` build.
import { matchApplicationServerKey } from './lib/push-key-match'
import { PUSH_RESYNC_FAILED_MESSAGE } from './lib/push-resync-marker'

declare let self: ServiceWorkerGlobalScope

// ─── Cache Names ───────────────────────────────────────────────────────────────
// Bump the version suffix whenever the caching strategy changes so the
// `activate` cleanup purges the previous generation's caches. v2 fixed the
// stale-app bug where navigations were served CacheFirst (see below).
//
// v3 is a purge, not a tuning change. Until it, the static route matched every
// `script` request with no origin test, so `telegram.org/js/telegram-web-app.js`
// was stored CacheFirst for 30 days — and `CacheableResponsePlugin({ statuses:
// [0, 200] })` accepts an ISP/DPI interception page returned as 200 just as
// happily as the real SDK. Once stored, that response survived every redeploy:
// a transient network failure promoted to a permanent one. Renaming the cache
// is what deletes it, because the `activate` handler above drops any
// `static-assets-*` generation that is no longer the current one — installed
// clients therefore lose the poisoned entries on their next load, with no
// separate migration step to forget.
const STATIC_CACHE = 'static-assets-v4'
// v4 is the same kind of purge as v3, one URL family over: until it, the
// static route also swallowed `/uploads/**` — the operator's branding icon,
// plan icons and custom emoji, proxied off the panel and NOT fingerprinted.
// `GET /uploads/branding/<file>` answers a 302 to `/icons/icon-512x512.png`
// (the stock Reiwa icon) while the panel is unreachable and the disk mirror is
// cold, so a single restart at the wrong moment pinned Reiwa's own icon under
// the operator's icon URL for 30 days. `reiwa.branding.invalidate` drops the
// server's mirror; it cannot reach CacheStorage in a subscriber's browser.
// Renaming is what deletes those entries — the `activate` handler above drops
// every `static-assets-*` generation that is no longer current.
// v4 drops FAQ responses from the service-worker cache. FAQ is edited live in
// the operator panel; a stale-while-revalidate hit could otherwise hide a new
// answer or attachment for the rest of the session (React Query would accept
// the stale 200 as fresh data). The page has its own built-in offline fallback,
// so caching this endpoint adds staleness without improving resilience.
// v5 drops the plan catalogue, and the rename is what takes it off the disk of
// every installed client. `/api/v1/plans` is resolved for the signed-in
// subscriber — plans offered only to them, their personal prices — and was
// stored under that one URL, so a slow or absent network showed one account's
// catalogue to the next account signed in on the same browser. Nothing here
// removes a stored entry once no route reads it; the `activate` handler
// deletes every `api-responses-*` generation that is no longer current.
const API_CACHE = 'api-responses-v5'
const NAV_CACHE = 'navigations-v2'

// ─── Strategy Configuration ────────────────────────────────────────────────────
// These define the ONLY valid strategy-to-route mappings.
// Any deviation is a configuration corruption and must trigger fail-fast.
const STRATEGY_MAP = {
  static: 'cache-first' as const,
  api: 'stale-while-revalidate' as const,
} as const

// ─── Strategy Violation Detection ──────────────────────────────────────────────
// Validates that the configured strategies match the expected mapping.
// If corrupted, prevents the app from loading.
function validateStrategyIntegrity(): boolean {
  // Verify static assets use cache-first (not stale-while-revalidate)
  if (STRATEGY_MAP.static !== 'cache-first') {
    return false
  }
  // Verify API responses use stale-while-revalidate (not cache-first)
  if (STRATEGY_MAP.api !== 'stale-while-revalidate') {
    return false
  }
  return true
}

// Workbox registers its own `activate` listener. This helper must therefore
// run during the service worker's initial evaluation, not from inside our
// custom activate handler (Chrome rejects listeners added after evaluation).
cleanupOutdatedCaches()

// Run validation on service worker activation
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      if (!validateStrategyIntegrity()) {
        // Strategy violation detected — fail fast
        // Unregister this service worker to prevent corrupted caching
        const clients = await self.clients.matchAll({ type: 'window' })
        for (const client of clients) {
          client.postMessage({
            type: 'STRATEGY_VIOLATION',
            message:
              'Service worker caching strategy configuration is corrupted. ' +
              'Static assets must use cache-first and API responses must use stale-while-revalidate.',
          })
        }
        // Force unregister to prevent corrupted behavior
        await self.registration.unregister()
        return
      }

      // Delete only old Reiwa runtime caches. CacheStorage is shared by every
      // application on the origin; deleting unknown names can destroy caches
      // owned by another app or a future worker.
      const cacheNames = await caches.keys()
      const validCaches = [STATIC_CACHE, API_CACHE, NAV_CACHE]
      const ownedCachePrefixes = ['static-assets-', 'api-responses-', 'navigations-']
      await Promise.all(
        cacheNames
          .filter(
            (name) =>
              !validCaches.includes(name) &&
              ownedCachePrefixes.some((prefix) => name.startsWith(prefix)),
          )
          .map((name) => caches.delete(name)),
      )

      // Take control of all clients immediately
      await self.clients.claim()
    })(),
  )
})

// ─── Install: activate the new SW immediately ────────────────────────────────
// Without skipWaiting the updated worker stays in "waiting" until every tab
// is closed, so users keep running the previous build for days. autoUpdate
// registration + skipWaiting here means a redeploy is picked up on the next
// load. Combined with NetworkFirst navigations (below) the fresh index.html
// always references the fresh hashed bundles.
self.addEventListener('install', () => {
  void self.skipWaiting()
})

// ─── Precaching (Application Shell) ───────────────────────────────────────────
// Workbox injects the precache manifest here at build time. This caches HTML,
// CSS, JS bundles — the application shell.
//
// `precache()` alone: it installs the shell and must be called during this
// initial evaluation (it adds install/activate listeners). The ROUTE that
// answers requests from that precache is registered further down, on purpose —
// see `addPrecacheRoute()` below the navigation route.
precache(self.__WB_MANIFEST)

// ─── Navigations (HTML): Network-First ────────────────────────────────────────
// CRITICAL: HTML navigations MUST be network-first, never cache-first. An SPA's
// index.html references hash-named JS/CSS bundles; if the HTML is served from a
// long-lived cache the app keeps loading STALE bundles forever after a redeploy
// (the "fix deployed but user still sees the old UI" bug). Network-first fetches
// the fresh shell when online and falls back to the cached copy only offline.
const navigationRoute = new Route(
  // Workbox may cache a 200 even with no-store. Neither consent nor session landing is an offline page.
  ({ request, url }) => request.mode === 'navigate' && !/^\/connect(?:\/authorize)?\/?$/i.test(url.pathname),
  new NetworkFirst({
    cacheName: NAV_CACHE,
    networkTimeoutSeconds: 5,
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 10, maxAgeSeconds: 24 * 60 * 60 }),
    ],
  }),
)

registerRoute(navigationRoute)

// ─── Precache responses ───────────────────────────────────────────────────────
// Registered AFTER the navigation route, and that ordering is the whole point.
// Workbox answers with the FIRST registered route whose matcher accepts the
// request, and `PrecacheRoute` resolves `/` to the precached `index.html` via
// its `directoryIndex` default. The usual `precacheAndRoute()` one-liner
// registers this route before everything else, so the entry document — the
// single most important URL on the origin — was served CACHE-FIRST, quietly
// contradicting the rule stated in capitals directly above.
//
// The visible cost was the document head. The API now injects the operator's
// PWA icon and app title into the served `index.html`, so a returning visitor
// landing on `/` kept receiving the build-time head — stock Reiwa icon, stock
// title — and would keep receiving it until the next deploy replaced the
// precache. Branding changes ship on their own schedule; deploys do not.
//
// Everything else in the precache is fingerprinted, so nothing but navigations
// changes behaviour: those now go network-first with the offline fallbacks
// already wired below (`NAV_CACHE`, then the precached shell in the catch
// handler).
addPrecacheRoute()

// ─── Static Assets: Cache-First Strategy ──────────────────────────────────────
// Matches hashed build assets (JS, CSS, fonts, images) on THIS origin. These
// are immutable — Vite fingerprints the filename — so cache-first is safe and
// fast. Documents are intentionally EXCLUDED here (handled by the
// network-first route above), and so is everything we did not build.
const staticAssetsRoute = new Route(
  ({ request, url }) => {
    // Never let document/navigation requests fall into cache-first.
    if (request.mode === 'navigate' || request.destination === 'document') {
      return false
    }
    // Same-origin only, and this test comes FIRST because everything below it
    // matches on shape alone. The route's whole justification is that Vite
    // fingerprints the filename, so the bytes behind a URL never change —
    // which is true of nothing on another origin. Without this it swallowed
    // three third-party scripts, and one of them cost users their accounts:
    // `telegram.org/js/telegram-web-app.js` (the Mini App SDK, on a network
    // that blocks telegram.org), Cloudflare Turnstile and Telegram's login
    // widget. Cross-origin responses arrive opaque, `CacheableResponsePlugin`
    // here admits status 0, and the entry then outlives 30 days of redeploys.
    // Third-party assets now simply fall through to the network, where the
    // browser's own HTTP cache still applies.
    if (url.origin !== self.location.origin) return false
    // Same-origin, and still not ours. Everything under `/uploads/` is
    // operator-uploaded content proxied off the admin panel: the branding /
    // PWA icon, plan icons, custom emoji. The fingerprint argument that
    // licenses cache-first everywhere else is simply false for them — the
    // operator replaces the bytes from a form, on a schedule that has nothing
    // to do with a redeploy, and the branding proxy can answer with the STOCK
    // Reiwa icon (a 302 to `/icons/icon-512x512.png`) during a panel outage.
    // Cache-first would pin either of those for 30 days. They fall through to
    // the network, where the proxy's own `max-age=86400` + ETag still apply.
    if (url.pathname.startsWith('/uploads/')) return false
    // Match assets directory
    if (url.pathname.startsWith('/assets/')) return true
    // Match static file types (JS, CSS, images, fonts)
    if (
      request.destination === 'script' ||
      request.destination === 'style' ||
      request.destination === 'font' ||
      request.destination === 'image'
    ) {
      return true
    }
    return false
  },
  new CacheFirst({
    cacheName: STATIC_CACHE,
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({
        maxEntries: 100,
        maxAgeSeconds: 30 * 24 * 60 * 60, // 30 days
      }),
    ],
  }),
)

registerRoute(staticAssetsRoute)

// ─── API Responses: Stale-While-Revalidate (ALLOW-LIST ONLY) ──────────────────
// Only operator-managed, non-personal config/catalog endpoints are cached.
// Caching account-scoped data (subscription, payments, devices, profile,
// referrals, support, auth/session, realtime) risks serving stale or
// cross-user data for a VPN/billing app, so those endpoints intentionally
// fall through to a plain network fetch (no SW caching) — see the negative
// list in the comment below.
//
// Cached (safe, public/config, GET):
//   /api/v1/branding         — operator branding
//   /api/v1/gateways         — enabled payment gateways (catalog, not user)
//
// `/api/v1/plans` is deliberately NOT SW-cached: the panel resolves the plan
// catalogue for the signed-in subscriber, and this cache is shared by whoever
// signs in next — see `CACHEABLE_API_EXACT` in `sw-cache-policy.ts`.
//
// The add-on catalog (/api/v1/add-ons/plan/...) is deliberately NOT SW-cached:
// it is money-facing (price/availability) and must not be served stale across
// sessions. React Query still caches it in-memory (60s) for snappy in-session
// navigation, and an outage now surfaces an explicit error state rather than a
// masked/stale list.
//
// `/api/v1/public-config` is also deliberately NOT SW-cached. A stale Workbox
// response could otherwise hide a `reiwa.branding.invalidate` webhook update
// even after the server cache has been cleared. Offline and cold-start support
// comes from the validated localStorage snapshot used by BrandingProvider; it
// never wins over an available network response.
//
// NOT cached (account-scoped / sensitive): /auth/*, /profile, /subscription,
//   /payments/*, /activity, /promo, /referrals, /devices, /partner,
//   /support, /linking/*, /push/*, /realtime/*.
// Every response of this cache is kept under its URL WITHOUT the settings
// version the page's watcher adds (`?v=`, `lib/config-versions.ts`): one entry
// per path, whatever the version — the one a plain read is answered from.
// Without it each operator save would add an entry, and the entry a plain read
// finds would stay the old one.
const versionFreeCacheKey = {
  cacheKeyWillBeUsed: async ({ request }: { request: Request }): Promise<string> => apiCacheKey(request.url),
}

// One set for both routes below: they share one cache, and one expiration
// bookkeeper keeps its entry count and ages.
const apiCachePlugins = [
  versionFreeCacheKey,
  new CacheableResponsePlugin({ statuses: [0, 200] }),
  new ExpirationPlugin({
    maxEntries: 50,
    maxAgeSeconds: 24 * 60 * 60, // 24h — config/catalog only, never account data
    purgeOnQuotaError: true, // Evict API cache entries first on quota exceeded
  }),
]

// A read that carries a settings version wants THAT version: the page's watcher
// saw the cabinet move on, and the cached copy is the one being replaced. It
// goes to the network first — the browser cache has never seen the URL either
// — and its answer refreshes the shared entry above, so the next plain read
// (the next visit's first load) is served the new copy too. With no network,
// the entry that exists is still better than an error. Registered BEFORE the
// stale-while-revalidate route: Workbox answers with the first match.
const versionedApiRoute = new Route(
  ({ url, request }) =>
    request.method === 'GET' && isCacheableApiPath(url.pathname) && isVersionedConfigRead(url),
  new NetworkFirst({
    cacheName: API_CACHE,
    plugins: apiCachePlugins,
  }),
)

registerRoute(versionedApiRoute)

const apiRoute = new Route(
  ({ url, request }) => {
    // Only ever cache idempotent reads; never POST/PUT/PATCH/DELETE.
    if (request.method !== 'GET') return false
    return isCacheableApiPath(url.pathname)
  },
  new StaleWhileRevalidate({
    cacheName: API_CACHE,
    plugins: apiCachePlugins,
  }),
)

registerRoute(apiRoute)

// ─── Offline Fallback ─────────────────────────────────────────────────────────
// Navigations are handled by the NetworkFirst `navigationRoute` above, which
// serves the cached shell when the network is unavailable. `setCatchHandler`
// is the single Workbox-blessed place to provide a last-resort response when a
// route's strategy throws (offline + empty cache) — using a second raw `fetch`
// listener would race the route and is unnecessary.
setCatchHandler(async ({ request }) => {
  if (request.mode === 'navigate') {
    const navCache = await caches.open(NAV_CACHE)
    const navHit = await navCache.match(request)
    if (navHit) return navHit
    const precache = await caches.open(
      'workbox-precache-v2-' + self.location.origin + '/',
    )
    const shell = await precache.match(new Request('/index.html'))
    if (shell) return shell
    return new Response(offlinePage(), {
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
      status: 503,
    })
  }
  return Response.error()
})

/**
 * The last-resort page: the network is down, the navigation cache is empty and
 * the precache has no shell. It used to be one hardcoded English paragraph, so
 * a Russian-speaking subscriber — the owner's audience — was told the app was
 * offline in a language they may not read.
 *
 * BOTH LANGUAGES, side by side and each tagged with its own `lang`, because the
 * service worker has no dictionaries and no session: it cannot know which
 * language this person chose, and it must not load the 200 KB bundle to ask.
 * `lang` on each paragraph is what keeps a screen reader from pronouncing one
 * of them with the other's voice.
 *
 * No script: the page has `location.reload()` behind a same-page link and not a
 * button with an inline handler, so a strict CSP cannot turn the only way out
 * into a dead control.
 */
function offlinePage(): string {
  return [
    '<!DOCTYPE html>',
    '<html>',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<title>Offline · Нет сети</title>',
    '<style>',
    'body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;margin:0;min-height:100vh;',
    'display:flex;align-items:center;justify-content:center;background:#121212;color:#f5f5f5}',
    'main{max-width:22rem;padding:2rem;text-align:center}',
    'h1{font-size:1.25rem;margin:0 0 .5rem}',
    'p{font-size:.875rem;line-height:1.5;color:#bdbdbd;margin:.5rem 0}',
    'a{display:inline-block;margin-top:1rem;padding:.6rem 1.2rem;border-radius:999px;',
    'background:#6750a4;color:#fff;text-decoration:none;font-size:.875rem}',
    '</style>',
    '</head>',
    '<body>',
    '<main>',
    '<h1 lang="ru">Нет подключения</h1>',
    '<p lang="ru">Кабинет недоступен без сети. Проверьте подключение и попробуйте снова.</p>',
    '<h1 lang="en">Offline</h1>',
    '<p lang="en">The app is not available offline. Please check your connection and try again.</p>',
    '<a href="" lang="ru">Обновить</a> <a href="" lang="en">Retry</a>',
    '</main>',
    '</body>',
    '</html>',
  ].join('')
}

// ─── Skip Waiting ─────────────────────────────────────────────────────────────
// Allow new service worker to activate immediately when updated
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting()
  }
})

// ─── Web Push: Notification Display ───────────────────────────────────────────
//
// Browsers (and iOS 16.4+ PWAs) deliver pushes to the SW even when the
// app is closed. We render the OS-level notification through
// `showNotification()` and route the click through `notificationclick`
// to open / focus the SPA at the desired URL.
//
// Payload shape — JSON sent by `WebPushService.sendToUser`:
//   { title: string, body: string, url?: string }
//
// When the payload doesn't parse (push service tickle without data,
// or malformed body) we render a fallback so the user knows something
// happened — Chrome shows a "This site has been updated in the
// background" if we don't, which looks broken.

interface WebPushPayload {
  readonly title?: string
  readonly body?: string
  readonly url?: string
  /**
   * How many notifications are unread AFTER this one — the number to draw on
   * the home-screen icon.
   *
   * A total, never an increment: two devices, a push arriving while the app is
   * open, a notification read somewhere else — anything counted locally drifts
   * within a day, and a wrong number on an icon is one the subscriber can see
   * and cannot correct. The panel knows the real figure, so the panel sends it.
   *
   * Absent from an older panel, and then the badge is simply left alone rather
   * than reset to something invented here.
   */
  readonly badgeCount?: number
  /**
   * The operator brand mark, sent by the panel because THIS FILE CANNOT
   * KNOW IT. A service worker is a static asset built long before the
   * operator uploaded anything, so every notification carried the stock
   * bundle icon no matter what was configured — reported from production
   * on 2026-08-24 with a screenshot of a notification reading `Reiwa`.
   *
   * Absent whenever the panel has nothing the notification shade can
   * actually decode: it filters `data:` URIs (they blow the ~4 KB push
   * payload budget and the push is then rejected outright) and SVG (the
   * shade takes raster only, so an SVG icon renders as nothing at all).
   * Absent therefore means "use the bundled mark", not "the panel forgot".
   */
  readonly icon?: string
  /**
   * The collapse key, chosen by the panel. PREFERRED OVER EVERYTHING BELOW.
   *
   * Two banners sharing a tag are one banner: the second replaces the first.
   * That is occasionally what you want and usually not, so the side that knows
   * which notification this is gets to say.
   *
   * The panel decides per type, and BOTH answers arrive here:
   *
   *   - a family key shared ON PURPOSE. `subscription-deadline` carries all
   *     five expiry stages, because they are one fact retold and the customer
   *     needs the current one rather than the history;
   *   - `<type>:<event id>`, unique per notification, for everything the panel
   *     has not declared a family — two support replies on two tickets, two
   *     cashback credits, two messages an operator typed by hand.
   *
   * So do not assume uniqueness, and do not try to impose it here: a panel
   * that shares a key is exercising the collapse deliberately. An older panel
   * sends nothing at all, and the fallback below derives a key locally.
   */
  readonly tag?: string
  /**
   * The notification's type, e.g. `expires_in_3_days`. Second choice.
   *
   * Coarser than `tag` by construction — a type is a class of notification, so
   * two of the same class collapse. The panel therefore sends it ONLY where
   * that is the right answer, beside a family `tag`; where each notification
   * is its own message the field is omitted rather than filled with a value
   * that would collapse two of them. Still strictly better than the URL,
   * which serves four types on `/renew` alone.
   */
  readonly type?: string
}

/**
 * A ceiling for the icon number, well under the API's unsigned-long-long range.
 * Nobody reads "9999+" as a count, and clamping means a mangled payload cannot
 * reach the throwing branch of `setAppBadge` at all.
 */
const MAX_BADGE_COUNT = 9999

/** Namespaced so these tags cannot collide with anything else on the origin. */
const NOTIFICATION_TAG_PREFIX = 'reiwa-notification:'

/**
 * A stable short digest of the banner's words. FNV-1a, and it is not security.
 *
 * `crypto.subtle.digest` is a promise and the notification options are built
 * synchronously; a hash that has to be awaited would mean holding the banner
 * behind it. All this has to do is separate two different sentences, which any
 * non-degenerate hash does.
 */
function fingerprint(text: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i)
    // `Math.imul` because `hash * 16777619` leaves float range on the second
    // character and every later byte then folds into the same few values.
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16)
}

/**
 * ONE TAG PER NOTIFICATION, not one per destination.
 *
 * A shared tag makes every banner replace the last one. It was the URL alone,
 * and the panel deep-links MANY types onto SIX pages — `/renew` serves
 * `expires_in_3_days`, `expires_in_1_days`, `expired` and `limited`. So a
 * weekend's worth of pushes arrived as one banner and the customer read the
 * last of them.
 *
 * It cost nothing while the panel sent `TTL: 60`: a closed browser could never
 * have more than one message waiting. The TTL is now a day, messages really do
 * queue, and this became reachable the moment that changed.
 *
 * The chain, in order:
 *   1. `tag` from the payload — the panel's own answer, honoured verbatim.
 *   2. `type` from the payload — a class of notification, still far finer than
 *      the URL.
 *   3. the destination PLUS a digest of the words. Two different sentences are
 *      two banners; a re-send of the same sentence still replaces its
 *      predecessor, which is the collapsing that was actually wanted.
 *
 * Steps 1 and 2 are forward compatibility with a panel that does not exist yet:
 * neither field is sent today, so every one of today's pushes takes step 3, and
 * this file needs no coordinated release to be correct.
 */
function resolveNotificationTag(data: WebPushPayload, url: string, words: string): string {
  if (typeof data.tag === 'string' && data.tag.length > 0) {
    return `${NOTIFICATION_TAG_PREFIX}${data.tag}`
  }
  if (typeof data.type === 'string' && data.type.length > 0) {
    return `${NOTIFICATION_TAG_PREFIX}${data.type}`
  }
  return `${NOTIFICATION_TAG_PREFIX}${url}#${fingerprint(words)}`
}

self.addEventListener('push', (event) => {
  const data: WebPushPayload = (() => {
    try {
      return event.data?.json() ?? {}
    } catch {
      return {}
    }
  })()

  const title = typeof data.title === 'string' && data.title.length > 0
    ? data.title
    : 'Reiwa'
  const body = typeof data.body === 'string' && data.body.length > 0
    ? data.body
    : ''
  const url = typeof data.url === 'string' && data.url.length > 0
    ? data.url
    : '/dashboard'

  const icon = typeof data.icon === 'string' && data.icon.length > 0
    ? data.icon
    : '/icons/icon-192x192.png'

  // The icon's number, set BEFORE the banner: this is the half that works when
  // the app is closed, which on iOS is the only time it can be set at all —
  // there the badge may only be touched from a push handler or a running page.
  // Guarded twice because both failure modes are ordinary: the API is missing
  // (Firefox, older Safari), or it rejects because notification permission was
  // never granted. Neither is worth losing the banner over.
  if (typeof data.badgeCount === 'number' && Number.isFinite(data.badgeCount)) {
    // The whole block sits in a `try`, not just the promise.
    //
    // `setAppBadge` is declared `[EnforceRange] unsigned long long`, so an
    // out-of-range argument throws a TypeError SYNCHRONOUSLY — before the
    // `.catch` can see anything, and before `showNotification` below. That
    // would trade a missing number for a missing notification. `Number.isFinite`
    // lets `1e30` through and `Math.floor` does not change it, so the guard
    // above is not enough on its own; the panel cannot send that, a mangled
    // payload can.
    try {
      const badging = self.navigator as Navigator & {
        setAppBadge?: (count?: number) => Promise<void>
        clearAppBadge?: () => Promise<void>
      }
      const count = Math.max(0, Math.min(Math.floor(data.badgeCount), MAX_BADGE_COUNT))
      event.waitUntil(
        (count > 0 ? badging.setAppBadge?.(count) : badging.clearAppBadge?.())?.catch(
          () => undefined,
        ) ?? Promise.resolve(),
      )
    } catch {
      // Absent, refused or refused-synchronously. The banner still goes out.
    }
  }

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon,
      // The BADGE deliberately stays the bundled mark. Android draws it as
      // a monochrome silhouette at roughly 24px: an arbitrary operator logo
      // becomes a grey blob there, which is worse than the shape that was
      // designed for it. The icon above is the one a subscriber actually
      // reads as branding.
      badge: '/icons/icon-192x192.png',
      data: { url },
      // See `resolveNotificationTag`. The URL alone collapsed four different
      // expiry notices into one banner.
      tag: resolveNotificationTag(data, url, `${title} ${body}`),
      // `renotify` makes the device buzz/sound even when an existing
      // notification with the same tag is replaced. The DOM lib types
      // omit this Chrome-supported field; cast to silence the
      // structural check without losing the runtime behaviour on
      // Chromium / Edge / Android.
      ...({ renotify: true } as Record<string, unknown>),
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const data = (event.notification.data ?? {}) as { url?: string }
  const targetUrl = typeof data.url === 'string' && data.url.length > 0
    ? data.url
    : '/dashboard'
  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      })
      // Prefer focusing an existing tab so we don't blow up the user's
      // window count on every notification.
      for (const client of all) {
        try {
          const clientUrl = new URL(client.url)
          const targetParsed = new URL(targetUrl, self.location.origin)
          if (clientUrl.origin === targetParsed.origin) {
            await client.focus()
            // Send the destination so the SPA's router can navigate
            // without a full reload.
            client.postMessage({ type: 'NAVIGATE', url: targetUrl })
            return
          }
        } catch {
          // If URL parsing fails, fall through to opening a new window.
        }
      }
      await self.clients.openWindow(targetUrl)
    })(),
  )
})

// ── Push subscription rotation ───────────────────────────────────────────────
//
// Browsers fire `pushsubscriptionchange` when they invalidate/rotate the push
// subscription (provider key rotation, periodic refresh, storage pressure).
// Without re-subscribing here the user silently stops receiving pushes — the
// classic "push worked yesterday, nothing today" failure. We mint a fresh
// subscription with the current VAPID key and re-register it on the BFF. Runs
// even when the app is closed (the SW is woken for this event).
self.addEventListener('pushsubscriptionchange', (event: Event) => {
  // THE ENDPOINT THE BROWSER IS RETIRING. Chrome hands both subscriptions to
  // this event, and the old one is the only thing that can tell the panel which
  // row to drop. Without it the row lives until the first send 410s it, and
  // until then one notification is delivered twice — once into the void.
  const change = event as ExtendableEvent & {
    readonly oldSubscription?: PushSubscription | null
    readonly newSubscription?: PushSubscription | null
  }
  change.waitUntil(resubscribePush(change.oldSubscription?.endpoint ?? null))
})

/**
 * Tell the open pages that a re-registration did not land.
 *
 * This used to be `console.warn`, which is decorative: a worker's console is a
 * separate pane (DevTools → Application → Service Workers) that nobody opens,
 * so the one side that KNEW push had stopped told nobody. The click handler
 * above already `postMessage`s clients; this uses the same machinery, and
 * `push-resync-marker.ts` retires the page's "already healed" marker on
 * receipt, so the next session change heals instead of the tab believing itself
 * done for the rest of its life.
 *
 * `includeUncontrolled`, because a page loaded before this worker claimed it is
 * exactly the page that will run the heal.
 */
async function reportSubscriptionNotSaved(status: number, endpoint: string): Promise<void> {
  try {
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const client of clients) {
      client.postMessage({ type: PUSH_RESYNC_FAILED_MESSAGE, status, endpoint })
    }
  } catch {
    // No clients, or the worker is being torn down. Nothing to salvage.
  }
}

async function resubscribePush(oldEndpoint: string | null = null): Promise<void> {
  try {
    const keyRes = await fetch('/api/v1/push/public-key', { credentials: 'include' })
    if (!keyRes.ok) return
    const { publicKey } = (await keyRes.json()) as { publicKey?: string }
    if (typeof publicKey !== 'string' || publicKey.length === 0) return
    const desiredKey = swUrlBase64ToArrayBuffer(publicKey)

    // THE OLD ONE GOES ONLY IF IT IS THE WRONG ONE.
    //
    // What stood here unsubscribed unconditionally, justified by: `subscribe()`
    // with a DIFFERENT `applicationServerKey` while a subscription is live
    // rejects with `InvalidStateError`. True — and only for a key MISMATCH.
    // Applied to every case it cost two things:
    //
    //   • If the `subscribe()` below then threw — offline, push service down,
    //     permission revoked between the two calls — the `catch` swallowed it
    //     and the browser was left with NO subscription at all, where before
    //     this handler ran it had a working one.
    //   • Chrome fires this event with `newSubscription` ALREADY ISSUED, and
    //     `getSubscription()` then returns that new one. So the handler
    //     unsubscribed a fresh, valid subscription in order to mint another.
    //
    // Compared instead. `unknown` — an engine that does not expose the key —
    // counts as "keep", for the reasons in `push-key-match.ts`.
    let sub = await self.registration.pushManager.getSubscription()
    if (
      sub !== null &&
      matchApplicationServerKey(sub.options?.applicationServerKey, desiredKey) === 'different'
    ) {
      await sub.unsubscribe().catch(() => undefined)
      sub = null
    }
    if (sub === null) {
      sub = await self.registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: desiredKey,
      })
    }
    const json = sub.toJSON()
    const saved = await fetch('/api/v1/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        endpoint: sub.endpoint,
        keys: { p256dh: json.keys?.p256dh ?? '', auth: json.keys?.auth ?? '' },
        userAgent: self.navigator?.userAgent ?? 'service-worker',
      }),
    })

    // THE ANSWER IS READ. It was not, and `fetch` does not reject on an HTTP
    // error — so a 401 from an expired session was swallowed by a `catch` that
    // could never fire for it, and the browser's NEW endpoint was never
    // registered. The old one then 410s on the next send and is pruned, and
    // push is dead for that browser until somebody signs in again.
    //
    // It bites unevenly, which is what made it look like a PWA-versus-browser
    // problem: an installed cabinet holds a 30-day session and is almost always
    // able to re-register, while a browser session lapses after a day.
    if (!saved.ok) {
      // THE SUBSCRIPTION IS KEPT. Undoing it here was the first thing written
      // and it was wrong twice over.
      //
      // It repaired nothing: `ensurePushSubscription()` re-POSTs on every
      // cabinet load whether or not a local subscription already exists, so
      // "a healthy local object the server has never heard of" was ALREADY
      // being re-registered — at the same endpoint, which is the outcome we
      // want. Unsubscribing only forced a fresh endpoint to be minted and left
      // the old row on the panel with nothing to delete it.
      //
      // And it fired far too widely. `!saved.ok` is not "the session lapsed":
      // it is also 429 from the shared per-IP rate limit (every customer behind
      // one NAT shares that budget), 503 while the BFF has no upstream client,
      // 500 on an upstream blip, and 403 when a proxy in front of the cabinet
      // does not pass `x-forwarded-proto`. Each of those is transient, and each
      // was destroying a perfectly good subscription that would have worked on
      // the very next send.
      //
      // Nothing is undone. The next cabinet load re-registers this exact
      // endpoint — and `stealth-layout.tsx` now retries that heal when it
      // fails, instead of marking the tab done before finding out.
      await reportSubscriptionNotSaved(saved.status, sub.endpoint)
      return
    }

    // ── AND ONLY NOW, the endpoint the browser retired ─────────────────────
    //
    // After the save, never before it. Retiring first and then failing to
    // register the replacement would leave the customer with no row at all;
    // this order costs, at worst, one row that 410s on the next send — which is
    // exactly where it stood before, so a failure here loses nothing.
    //
    // Guarded against `oldEndpoint === sub.endpoint`, which is the ordinary
    // case when the subscription was reused: deleting it would drop the row
    // that was just written.
    if (
      typeof oldEndpoint === 'string' &&
      oldEndpoint.length > 0 &&
      oldEndpoint !== sub.endpoint
    ) {
      await fetch('/api/v1/push/unsubscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ endpoint: oldEndpoint }),
      }).catch(() => undefined)
    }
  } catch {
    // Best-effort — re-subscription is retried on the next cabinet load via
    // `ensurePushSubscription()`.
  }
}

function swUrlBase64ToArrayBuffer(base64String: string): ArrayBuffer {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = self.atob(base64)
  const buffer = new ArrayBuffer(raw.length)
  const view = new Uint8Array(buffer)
  for (let i = 0; i < raw.length; i += 1) {
    view[i] = raw.charCodeAt(i)
  }
  return buffer
}
