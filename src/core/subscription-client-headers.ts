/**
 * What a VPN app says about itself when it asks for its subscription - and what
 * the merged link of a plan of two parts (`/sub/m/<token>`) has to pass on.
 *
 * Remnawave's HWID device limit takes the device from the headers of the
 * subscription request: `x-hwid` (the only required one), `x-device-os`,
 * `x-ver-os`, `x-device-model` and `user-agent`
 * (https://docs.rw/docs/features/hwid-device-limit). On the merged link the app
 * asks this cabinet, the cabinet asks the panel and the panel asks Remnawave
 * for both profiles. While only the User-Agent made that trip, a Remnawave with
 * the limit on saw a request with no device in it and answered "HWID not
 * supported": no servers, and no device registered.
 *
 * ── The wire ────────────────────────────────────────────────────────────────
 *
 *   x-client-user-agent:     Happ/3.1.0/ios
 *   x-client-x-hwid:         UE42LJXu4DbiCaBv
 *   x-client-x-device-os:    iOS
 *   x-client-x-ver-os:       18.3
 *   x-client-x-device-model: Iphone 14 Pro Max
 *
 * `x-client-<name>` for every one of them, `x-client-user-agent` being the
 * spelling the panel already read: a `user-agent` on that call would be the
 * cabinet's own, not the app's. A panel from before the device headers reads
 * the User-Agent and ignores the rest.
 *
 * An allow-list, checked for shape only - one line of printable ASCII, at most
 * 256 characters. Anything else is dropped and the call goes on without it, as
 * if the app had not sent it. Whether an `x-hwid` is a good one is Remnawave's
 * question, not the cabinet's.
 *
 * NOT relayed: the app's address. Remnawave only records the address a
 * subscription was asked from, and takes it from its own reverse proxy.
 *
 * ── MIRROR, NOT A SHARED MODULE ─────────────────────────────────────────────
 * The list, the prefix and the shape rule are a hand-copy of
 *   rezeis/rezeis-admin/src/modules/subscription-parts/utils/subscription-client-headers.util.ts
 * The panel filters again with its own copy, so a header added only here is
 * dropped there, and one added only there never leaves the cabinet.
 */
export const SUBSCRIPTION_CLIENT_HEADERS = ['user-agent', 'x-hwid', 'x-device-os', 'x-ver-os', 'x-device-model'] as const;

export type SubscriptionClientHeader = (typeof SUBSCRIPTION_CLIENT_HEADERS)[number];
export type SubscriptionClientHeaders = Readonly<Partial<Record<SubscriptionClientHeader, string>>>;

export const SUBSCRIPTION_CLIENT_HEADER_PREFIX = 'x-client-';
export const SUBSCRIPTION_CLIENT_HEADER_MAX_LENGTH = 256;

const PRINTABLE_ASCII = /^[\x20-\x7E]+$/;

/** The allow-listed, well-formed headers, each asked of `read` by its own name. */
export function readSubscriptionClientHeaders(read: (name: SubscriptionClientHeader) => unknown): SubscriptionClientHeaders {
  const headers: Partial<Record<SubscriptionClientHeader, string>> = {};
  for (const name of SUBSCRIPTION_CLIENT_HEADERS) {
    const value = read(name);
    if (isRelayable(value)) headers[name] = value;
  }
  return headers;
}

/** The same headers as the panel reads them: `x-client-<name>`. Filtered again, whoever built the object. */
export function toPanelClientHeaders(headers: SubscriptionClientHeaders): Record<string, string> {
  const source: Readonly<Record<string, unknown>> = headers;
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(readSubscriptionClientHeaders((header) => source[header]))) {
    out[`${SUBSCRIPTION_CLIENT_HEADER_PREFIX}${name}`] = value;
  }
  return out;
}

function isRelayable(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= SUBSCRIPTION_CLIENT_HEADER_MAX_LENGTH &&
    value.trim() !== '' &&
    PRINTABLE_ASCII.test(value)
  );
}
