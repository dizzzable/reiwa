/**
 * `?next=` — the destination a deep-link was aiming at, carried across the
 * screens that stand between the launch and it.
 *
 * A Mini App deep-link opens the cabinet straight on a route (`${miniAppUrl}
 * /renew`, from the expiry notification's «Продлить» button). Everything
 * between that document and `/renew` — the bootstrap hand-off, and then the
 * credential gates in `StealthLayout` — is a redirect, and a redirect that
 * forgets where the user was going lands them on `/dashboard` instead. The
 * intended page is not recoverable at that point: the launch is spent and the
 * notification is not coming again.
 *
 * The validation is the one `tma-bootstrap-page` already applied, moved here so
 * the gates cannot drift from it: a same-origin absolute path and nothing else.
 * `//evil.example` is a protocol-relative URL that `navigate()` would happily
 * follow off-app, and a bare `evil.example` would resolve against the current
 * route — so `next` must start with exactly one `/`.
 */

/**
 * A backslash, a space, or an ASCII control character.
 *
 * Browsers parse a path as a URL, and a URL parser discards tabs and newlines
 * and reads `\` as `/`: `/<TAB>/evil.example` passes a check for "starts with
 * one slash" and is then `//evil.example`, another origin. Every consumer
 * navigates with `replace`, so today that ends in a SecurityError thrown out of
 * `history.replaceState` — a page frozen on its splash — rather than a redirect;
 * one consumer switching to `push` would make it an open redirect. A path the
 * router itself built never contains these characters (they arrive
 * percent-encoded), so refusing them costs no genuine destination.
 */
// The control characters ARE the point: this is the list a browser strips or
// rewrites on its way to a URL, which is how «/%0a/evil» becomes a second
// origin. Written as escapes, not as literal bytes.
// eslint-disable-next-line no-control-regex
const UNSAFE_IN_PATH = /[\\\x00-\x20\x7f]/

/** A `next` value that is safe to navigate to, or `null`. */
export function sanitizeNextDestination(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null
  if (UNSAFE_IN_PATH.test(raw)) return null
  return raw.startsWith('/') && !raw.startsWith('//') ? raw : null
}

/** This document's validated `?next=`, or `null`. */
export function readNextDestination(
  search: string = typeof window === 'undefined' ? '' : window.location.search,
): string | null {
  return sanitizeNextDestination(new URLSearchParams(search).get('next'))
}

/**
 * Where a sign-in (or the sign-in right after sign-up) continues: a page the
 * server asked for first — a required step, never `/` or `/dashboard` — with
 * the destination riding along; else the validated `next`; else the dashboard.
 * A `next` that leads back to the sign-in form is no destination.
 */
export function postAuthDestination(redirectUrl: string | undefined | null, next: string | null): string {
  const server = sanitizeNextDestination(redirectUrl)
  if (server !== null && pathOf(server) !== '/' && pathOf(server) !== '/dashboard') {
    return server.includes('?') ? server : `${server}${nextDestinationQuery(next)}`
  }
  return next !== null && pathOf(next) !== '/sign-in' ? next : '/dashboard'
}

/** The path of a same-origin target, lower-cased, with no trailing slash. */
function pathOf(target: string): string {
  let path = new URL(target, 'https://cabinet.invalid').pathname.toLowerCase()
  while (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1)
  return path
}

/**
 * `?next=<encoded>` for appending to a redirect target, or `''`.
 *
 * Empty for anything that fails validation, so a crafted value is dropped at
 * the point it would be forwarded rather than carried one screen further.
 */
export function nextDestinationQuery(raw: string | null | undefined): string {
  const destination = sanitizeNextDestination(raw)
  return destination === null ? '' : `?next=${encodeURIComponent(destination)}`
}
