// ─── Session ─────────────────────────────────────────────────────────────────
export interface ReiwaWebAccount {
  id: string;
  login: string | null;
  email: string | null;
  emailVerifiedAt: string | null;
  requiresPasswordChange: boolean;
}

/**
 * What `GET /api/v1/session` answers. Two shapes reach the SPA:
 *   - the panel's payload, passed through by `src/api/routes/profile.ts` — the
 *     ordinary case. `mapInternalUserSession` in rezeis-admin builds it and
 *     sends `id` and `telegramId`, and NO `userId`;
 *   - the legacy Telegram session (`src/lib/session-store.ts`), which the route
 *     falls back to when the panel does not answer — `telegramId` and a numeric
 *     `userId`, and no `id`.
 * So neither `id` nor `userId` is on every session. An account is `id`, then
 * `telegramId`.
 */
export interface ReiwaSession {
  /** Canonical reiwa_id (CUID) — stable across login channels. On every panel payload; absent on the legacy fallback. */
  id?: string;
  telegramId: string | null;
  /** Legacy session only — the panel payload does not carry it. Never an account key. */
  userId?: number;
  name: string;
  username?: string;
  role: string;
  /** Optional recovery email migrated onto the User row. */
  email?: string | null;
  /** Web-account sub-object — present once the user owns login credentials. */
  webAccount?: ReiwaWebAccount | null;
  /** Server-persisted onboarding-tour state. `false` → the tour auto-starts. */
  onboardingCompleted?: boolean;
  /**
   * The panel's block flag. Read from the session so the profile header can say
   * «Заблокирован» instead of a permanent «Активен»; the BFF already acts on it
   * (`api/lib/stale-user-session.ts`) but never put it in the header.
   */
  isBlocked?: boolean;
  /** When the account was created (ISO). Absent from an older panel. */
  createdAt?: string;
  /** Latest cabinet activity the panel recorded (ISO), or `null`. */
  lastSeenAt?: string | null;
  /** The account's stored language (`ru` / `en`, upper-cased by the panel). */
  language?: string;
  /**
   * The account's own light/dark choice, when one was made
   * (`PATCH /me/theme-mode`). Absent from a panel older than the column, where
   * the per-browser `localStorage` copy is the only record.
   */
  themeMode?: "light" | "dark" | null;
  /** Permanent personal discount (%) — drives the violet promo-icon glow. */
  personalDiscount?: number;
  /** One-time next-purchase discount (%) — drives the amber promo-icon glow. */
  purchaseDiscount?: number;
}

// ─── Plans ───────────────────────────────────────────────────────────────────
// Mirrors the rezeis public catalog payload (`/api/v1/plans` →
// `PlanCatalogPlanInterface`). The catalog already filters to active,
// non-archived, context-available plans, so there are no `isActive` /
// `isArchived` flags on the wire.
export interface PlanPrice {
  /** Payment gateway this price is offered through (e.g. "STRIPE"). */
  gatewayType?: string;
  currency: string;
  /** Price before any discount, as a decimal string from the backend. */
  originalPrice?: string;
  /** Effective price. Number in legacy shape, decimal string in catalog. */
  price: number | string;
  discountPercent?: number;
  discountSource?: string;
  supportedPaymentAssets?: string[];
}

export interface PlanDuration {
  id: string | number;
  days: number;
  prices: PlanPrice[];
  /**
   * Loyalty points the buyer earns for this duration at the price shown above
   * (already discount-aware — the panel computes it from the effective price).
   * Absent / `null` / `0` all mean "show nothing": an older panel, cashback
   * switched off, or a buyer who is excluded from it (a partner).
   */
  cashbackPoints?: number | null;
}

/**
 * The second part of a plan of two parts, as the public catalog publishes it:
 * its own traffic allowance and the operator's two captions.
 *
 * The part's Remnawave squad identifiers are NOT here — the panel never puts
 * them in a public payload — and nothing here needs them: this is what a buyer
 * is shown, not how their profile is built.
 */
export interface PlanSecondPart {
  /** GB for this part; `null` is unlimited. */
  trafficLimit: number | null;
  /** Caption of the FIRST part, up to 24 characters. */
  primaryLabel: string;
  /** Caption of this part's servers, up to 24 characters. */
  serverLabel: string;
  /** Which part the VPN app shows. */
  shownInApp: "primary" | "secondary";
}

export interface Plan {
  id: string | number;
  name: string;
  description: string | null;
  tag: string | null;
  /** Optional lucide icon key for the plan card (falls back to type-derived icon). */
  icon?: string | null;
  type: "TRAFFIC" | "DEVICES" | "BOTH" | "UNLIMITED";
  availability: string;
  trafficLimit: number | null; // GB
  deviceLimit: number | null;
  trafficLimitStrategy: string;
  /**
   * The plan's second part — its own servers and its own traffic allowance —
   * or absent/`null` for a plan of one part. A subscription of two parts counts
   * its traffic twice, so a card that prints only the first allowance tells the
   * buyer half of what they get.
   */
  secondPart?: PlanSecondPart | null;
  // `internalSquads` and `externalSquad` used to be declared here. They were
  // the operator's Remnawave squad identifiers, they arrived in a public
  // response, and nothing in this bundle ever read them — the declaration was
  // the only trace they left. The panel stopped sending them and the BFF strips
  // them from an older panel's answer; do not put them back.
  orderIndex: number;
  /** True when this is a trial-availability plan (always creates a trial sub). */
  isTrial?: boolean;
  /** For trial plans: whether it is free (claimed) or paid (purchased). */
  trialFree?: boolean;
  durations: PlanDuration[];
  /**
   * Gateway-independent, operator-configured prices for catalog display only
   * ("от X / N дн" on the tariff card). Present even when no payment gateway is
   * active, unlike `durations[].prices`. Checkout still uses `durations`.
   */
  displayPrices?: { currency: string; price: number | string; days: number }[];
}

// ─── Subscription ────────────────────────────────────────────────────────────
export type SubscriptionStatus =
  | "ACTIVE"
  | "DISABLED"
  | "LIMITED"
  | "EXPIRED"
  | "DELETED";

export interface Subscription {
  id: string;
  userTelegramId?: string;
  userRemnaId: string | null;
  /** Human-readable Remnawave profile name (e.g. `rz_login_sub`) shown on the card. */
  profileName?: string | null;
  status: SubscriptionStatus;
  isTrial: boolean;
  /**
   * True only for a FREE trial. Both free and paid trials are one-time and
   * non-renewable; the dashboard routes either kind through an upgrade.
   * Optional for backward compatibility with older payloads.
   */
  trialFree?: boolean;
  trafficLimit: number | null; // GB
  /** Traffic consumed so far (GB). null when usage data is unavailable. */
  trafficUsed?: number | null;
  deviceLimit: number | null;
  expireAt?: string; // Legacy alias
  expiresAt: string | null; // ISO date (canonical)
  url: string | null;
  /**
   * The cabinet's signature over `url`, which the connect screen hands to the
   * public `/connect/open` page so it can ask whether this cabinet issued the
   * subscription (`src/api/lib/connect-handoff-signature.ts`). Sent by
   * `GET /subscriptions/all` on every subscription that has a url; absent on
   * every other route.
   */
  connectSignature?: string;
  /**
   * «Помощь с подключением» for this subscription, decided by the panel on
   * `GET /subscriptions/all` and relayed by the BFF untouched. ABSENT from a
   * panel older than the feature, which must read exactly like `null`: no
   * banner, no help pending. Read it through `readConnectHelp`
   * (`features/dashboard/connect-help.ts`), never directly.
   */
  connectHelp?: SubscriptionConnectHelp | null;
  configUrl?: string | null;
  /**
   * Present on a subscription of two parts whose `url` IS this cabinet's merged
   * link (`<cabinet>/sub/m/<token>`), and only there: the BFF puts that link in
   * `url` and drops the token from every row it could not build one for
   * (`src/lib/merged-subscription-link.ts`). Nothing here builds a link from
   * it — `url` is the link. Its presence says the subscription has no external
   * page: a browser opening that `url` is sent back to the cabinet, so
   * «Подключить» stays inside it (`features/dashboard/connect-door.ts`).
   */
  mergedLinkToken?: string;
  /**
   * The two parts of a subscription whose plan has a second part — exactly two,
   * the primary first — and ABSENT for an ordinary subscription, which every
   * screen must keep drawing exactly as before. Each part has its own servers
   * and its own traffic; `trafficLimit` / `trafficUsed` above stay the panel's
   * figures for the subscription as it always sent them. Read it through
   * `readSubscriptionParts` (`lib/subscription-parts.ts`), never directly.
   */
  parts?: SubscriptionPart[];
  plan: {
    id: string | null;
    name: string | null;
    type: string | null;
    /**
     * Plan icon frozen in the subscription snapshot (lucide key, `custom:<id>`,
     * or a `:emoji:` shortcode). Rendered beside the plan name on the card;
     * null → fall back to the connectivity (Wifi/WifiOff) status glyph.
     */
    icon?: string | null;
  } | null;
  createdAt: string;
  startedAt?: string | null;
  updatedAt?: string;
}

/**
 * One part of a subscription of two parts (`Subscription.parts`): a set of
 * servers with a traffic allowance of its own, counted apart from the other's.
 */
export interface SubscriptionPart {
  key: 'primary' | 'secondary';
  /** The operator's caption, up to 24 characters; may hold a plain emoji («Обычные», «🛡 Обход»). */
  label: string;
  /** GB; `null` is unlimited. */
  trafficLimit: number | null;
  /** GB; `null` is "not known", which is not zero. */
  trafficUsed: number | null;
  /** This part's traffic is spent: its servers are off, the other part's still work. */
  limited: boolean;
  /** The part whose usage the VPN app shows. */
  shownInApp: boolean;
}

/**
 * The panel's answer about one subscription that was bought and never
 * connected. `null` on the wire when nothing is owed.
 */
export interface SubscriptionConnectHelp {
  /** Help was sent (bot, push, e-mail, the banner or a broadcast) and the VPN has still never connected. */
  readonly pending: boolean;
  /** The help could reach the customer only here: the dashboard banner. Not dismissed, not opted out. */
  readonly banner: boolean;
}

// ─── Action policy ───────────────────────────────────────────────────────────
export interface ActionPolicy {
  canBuy: boolean;
  canRenew: boolean;
  canUpgrade: boolean;
  canTrial: boolean;
  requiresNewSubscription?: boolean;
  /** Non-DELETED subscriptions the user currently holds. */
  activeSubscriptionCount?: number;
  /**
   * Effective cap (per-user `maxSubscriptions` raised by the global multi-sub
   * default when that policy is enabled).
   */
  maxSubscriptions?: number;
  /** True when activeSubscriptionCount >= maxSubscriptions. */
  limitReached?: boolean;
  /**
   * The subscription the policy was asked about has no end date, so there is
   * nothing to renew (`features/renewal/lifetime-renewal.ts`). Absent from a
   * panel older than the rule.
   */
  lifetime?: boolean;
}

// ─── Quote ───────────────────────────────────────────────────────────────────
export interface SubscriptionQuote {
  planId: string | number;
  planName: string;
  durationDays: number;
  currency: string;
  basePrice: number;
  discountPercent: number;
  finalPrice: number;
  gatewayType: string;
  /** Present only when the upstream couldn't price the selection. */
  warning?: string;
  /**
   * UPGRADE only: what the subscription keeps above the new plan — paid
   * add-ons, an operator's raise, a bonus. Absent when nothing carries, and
   * from a panel older than the field.
   */
  carriedAbovePlan?: CarriedAbovePlan;
  /**
   * UPGRADE only: whole days the old plan's paid remainder adds to the new
   * term — an estimate, counted again at payment. Absent from a panel older
   * than the field; 0 when nothing converts.
   */
  paidRemainderDays?: number;
  /**
   * UPGRADE only: the live add-ons the subscription keeps across the upgrade,
   * each with the end it will have — its own date, never later than the new
   * end. Never counted in `carriedAbovePlan`. Absent when there are none, and
   * from a panel older than the field.
   */
  activeAddOns?: ActiveAddOnKept[];
}

/** A live add-on an upgrade keeps, as the BFF re-states it. */
export interface ActiveAddOnKept {
  type: "EXTRA_TRAFFIC" | "EXTRA_DEVICES";
  /** Gigabytes for traffic, a count for devices. */
  value: number;
  /** ISO instant; `null` — until the subscription ends (a new term with no end). */
  expiresAt: string | null;
  /**
   * The part of a subscription of two parts the traffic was bought for, when
   * it is the SECOND one (the panel's `part`). Absent for the first part,
   * devices, a subscription of one part, and an older panel. Read it through
   * `describeActiveAddOns` (`features/upgrade/active-add-ons.ts`), never
   * directly.
   */
  part?: "primary" | "secondary";
}

/** What an upgrade keeps above the new plan, as the BFF re-states it. */
export interface CarriedAbovePlan {
  deviceLimit: number;
  trafficLimitGb: number;
  /** Unlimited devices stay on a finite new plan (an operator's setting). */
  unlimitedDevices: boolean;
  /** Unlimited traffic stays on a finite new plan (an operator's setting). */
  unlimitedTraffic: boolean;
  /**
   * Gigabytes kept above the new plan's SECOND part, on a subscription of two
   * parts that keeps its second part: extra traffic bought for it, an
   * operator's raise, a legacy add-on. Absent when nothing carries — and from a
   * panel older than the field, which the review renders as no line at all.
   */
  secondTrafficLimitGb?: number;
  /**
   * A second part an operator made unlimited over the finite limit its plan
   * issued stays unlimited onto a finite new plan. Absent when it does not.
   */
  secondUnlimitedTraffic?: boolean;
}

// ─── Renewal (combined multi-subscription) ───────────────────────────────────
export interface RenewalOptionItem {
  subscriptionId: string;
  planId: string | null;
  planName: string | null;
  durationDays: number | null;
  /** Durations the target plan offers, so the UI can re-pick the renewal term.
   *  Empty when the item isn't renewable. */
  availableDurations: { id: string; days: number }[];
  currency: string | null;
  amount: string | null;
  discountPercent: number;
  renewable: boolean;
  /** True when the sub has no inherent plan and the user must pick a tariff. */
  requiresPlanSelection?: boolean;
  warnings: { code: string; message: string }[];
}

export interface RenewalOptions {
  userId: string;
  items: RenewalOptionItem[];
  /** Common currency across priceable items, or null when none/mixed. */
  currency: string | null;
  /** Sum of priceable item amounts as a decimal string, or null. */
  total: string | null;
}

// ─── Checkout ────────────────────────────────────────────────────────────────
// Mirrors the backend `InternalPaymentCheckoutInterface`. The provider redirect
// URL is `checkoutUrl` (may be null for non-redirect flows like Telegram Stars).
export interface CheckoutResult {
  paymentId: string;
  checkoutUrl: string | null;
  gatewayType: string;
  currency: string;
  amount: string;
  providerMode?: string;
}

// ─── Payment status ──────────────────────────────────────────────────────────
export type PaymentPurchaseType = "NEW" | "ADDITIONAL" | "RENEW" | "UPGRADE";

export type SubscriptionProvisioningStatus =
  | "NOT_APPLICABLE"
  | "FULFILLING"
  | "PROFILE_PENDING"
  | "READY"
  | "FAILED";

export interface PaymentStatus {
  paymentId: string;
  status: "PENDING" | "COMPLETED" | "CANCELED" | "FAILED";
  gatewayType: string;
  purchaseType: PaymentPurchaseType;
  /** Decimal wire value. Kept as a string to avoid monetary precision loss. */
  amount: string;
  currency: string;
  checkoutUrl: string | null;
  failureReason: string | null;
  subscriptionId: string | null;
  subscriptionProvisioningStatus: SubscriptionProvisioningStatus;
  subscriptionProvisioningFailureCode: "PROFILE_SYNC_FAILED" | null;
  /**
   * Loyalty points credited for THIS payment. The panel sends it only when it
   * is worth showing (> 0), so absent / `null` means "say nothing".
   */
  cashbackPoints?: number | null;
  /**
   * An Antilopay SBP sign-up whose plan comes with its first charge (panel
   * 0.9.7.77+): the payer confirmed the subscription in the bank and the first
   * charge is awaited — at once, or on `firstChargeAt` (a day, at 00:00 UTC)
   * after the delay — or that charge did not come. Absent from an older panel,
   * `null` for every other payment.
   */
  autopaySignUp?: AutopaySignUpStatus | null;
  updatedAt: string;
}

export interface AutopaySignUpStatus {
  readonly state: "AWAITING_FIRST_CHARGE" | "FIRST_CHARGE_FAILED";
  readonly firstChargeAt: string | null;
}

// ─── Transaction ─────────────────────────────────────────────────────────────
//
// The panel's own projection (`InternalUserTransactionInterface`): flat fields,
// no nested price object. The screen tolerates both — it reads `pricing` from a
// legacy shape and `amount` from this one.
export interface Transaction {
  id: string | number;
  paymentId: string;
  status: "PENDING" | "COMPLETED" | "CANCELED" | "REFUNDED" | "FAILED";
  gatewayType: string;
  currency: string;
  /** Decimal wire value of this payment's amount, as the panel sends it. */
  amount?: string;
  pricing?: { finalPrice: number; currency: string };
  plan?: { id: number; name: string } | null;
  /** Human title (add-on receipt name / plan name) when available. Falls back
   *  to the gateway label. */
  title?: string | null;
  /**
   * The provider's own invoice link, captured when the draft was created.
   * Present on a payment that can still be finished — the way back into an
   * unpaid checkout from the history, long after the tab that started it is
   * gone. Absent from a panel older than the field.
   */
  checkoutUrl?: string | null;
  /**
   * The «Мой налог» income receipt filed for this payment. Absent when the
   * panel files none for the gateway, before registration, and after the
   * receipt was voided by a refund.
   */
  receiptUuid?: string | null;
  createdAt: string;
}

export interface TransactionsResponse {
  /** Absent from older panels. null denotes the last page. */
  nextCursor?: string | null;
  transactions: Transaction[];
  /** Rows behind the current filter, every page together. */
  total: number;
  /** Which page this is, and how big — echoed by the panel. */
  page?: number;
  limit?: number;
}

// ─── Add-on entitlements ("My add-ons") ──────────────────────────────────────
export interface UserAddOnEntitlement {
  id: string;
  subscriptionId: string;
  /** Catalog add-on id (null for legacy rows) — used by the renewal re-offer
   *  to match a previously-activated add-on to the current eligibility catalog. */
  addOnId: string | null;
  receiptName: string;
  type: "EXTRA_TRAFFIC" | "EXTRA_DEVICES";
  valuePerUnit: number;
  quantity: number;
  lifetime: "UNTIL_NEXT_RESET" | "UNTIL_SUBSCRIPTION_END";
  state: string;
  currency: string;
  totalAmount: string;
  purchasedAt: string;
  activatedAt: string | null;
  expiresAt: string | null;
  /**
   * Which bound ends it: Remnawave's traffic reset, or the end of the
   * subscription. `null` for a row with no end. Absent from a panel that
   * predates it — the row then keeps its old wording.
   */
  endsBound?: "reset" | "subscription_end" | null;
  /** The reset instant a reset-bound add-on ends at (ISO) — the moment shown; `null` otherwise. */
  resetAt?: string | null;
  /**
   * The part of a subscription of two parts this traffic was bought for.
   * Absent for a subscription of one part, for devices (shared by both parts),
   * and from a panel that predates the feature — the row then names no part.
   */
  targetPart?: "primary" | "secondary";
}

export interface AddOnEntitlementsResponse {
  entitlements: UserAddOnEntitlement[];
  /** The operator's «Часовой пояс» (IANA) these dates are shown in; `null` = UTC. Absent from an older panel. */
  displayTimeZone?: string | null;
}

// ─── Notifications ───────────────────────────────────────────────────────────
// Raw shape as returned by the rezeis edge (`/api/internal/user/notifications`):
// the server sends the event type + JSON payload + read timestamp, and the
// human-readable title/body are derived client-side (localized) via
// `presentNotification`.
export interface UserNotification {
  id: string;
  type: string;
  payload?: Record<string, unknown> | null;
  readAt?: string | null;
  createdAt: string;
}

export interface NotificationsResponse {
  /** Absent from older panels. null denotes the last page. */
  nextCursor?: string | null;
  unreadSupportByTicket?: Record<string, number>;
  notifications: UserNotification[];
  total?: number;
}

/** A broadcast's picture, GIF or clip, as the panel's feed row carries it. */
export interface NotificationMedia {
  /** `/uploads/broadcast/<file>` (relayed by this cabinet) or an https URL. */
  url: string;
  kind: "image" | "video" | "animation";
}

/** A link button of a broadcast: an https URL or a path inside the cabinet. */
export interface NotificationLinkButton {
  label: string;
  url: string;
}

/** Localized, display-ready notification produced by `presentNotification`. */
export interface PresentedNotification {
  id: string;
  type: string;
  title: string;
  body: string;
  isRead: boolean;
  createdAt: string;
  /** Rezeis Admin with completeness C3 and later; absent for a text-only row. */
  media?: NotificationMedia | null;
  buttons?: NotificationLinkButton[];
}

// ─── Referrals ───────────────────────────────────────────────────────────────
/**
 * Terms of the referral program itself, as the panel reports them.
 *
 * Distinct from `programAvailable` on the summary, which answers a different
 * question: whether THIS user may take part (the invited-only gate). A client
 * needs both — the first decides whether to advertise the program at all, the
 * second whether this person can act on it.
 */
export interface ReferralProgram {
  /**
   * Operator kill-switch, mirroring the payout engine: only an explicit
   * `false` in `referralSettings` disables accrual, an absent flag leaves it
   * on. The panel resolves that, so this is already the engine’s answer.
   */
  enabled: boolean;
  /**
   * Level-1 reward, or `null` when the engine would create nothing for a
   * qualifying referral — which is what a zero amount means to
   * `createConfiguredRewards`, not “0 points”.
   *
   * The UNIT is the operator’s choice. Rendering “days” for `POINTS` (or the
   * reverse) is not a cosmetic slip — it promises a different thing than the
   * one that gets granted.
   */
  reward: { type: 'POINTS' | 'EXTRA_DAYS'; amount: number } | null;
  /** Absent on older panels and for a disabled second tier. */
  secondReward?: { type: 'POINTS' | 'EXTRA_DAYS'; amount: number };
}

export interface ReferralSummary {
  totalReferrals: number;
  qualifiedReferrals: number;
  pointsBalance: number;
  /** Whether the invited-only gate lets THIS user take part. */
  programAvailable: boolean;
  /** Permanent, reusable share code (the reiwa_id) — not an invite token. */
  referralCode: string | null;
  /** Under INVITED access a minted token is required to admit a sign-up. */
  admissionRequiresInvite?: boolean;
  /**
   * OPTIONAL because a panel older than this field omits it entirely, and a
   * missing key must stay distinguishable from `{ enabled: false }`: one means
   * “the operator turned it off”, the other “this panel cannot say”. Treating
   * them alike is how a working program would silently stop being advertised.
   */
  program?: ReferralProgram;
  /**
   * Whether the operator pays points back on the customer's OWN purchases,
   * not just on invited friends. OPTIONAL for the same reason `program` is:
   * a panel older than the field omits it, and `undefined` must not be read
   * as `false` — it only means "this panel cannot say". It changes one
   * sentence of copy, so the safe reading is the narrower promise.
   */
  cashbackEnabled?: boolean;
}

export interface ReferralInvite {
  token: string;
  expiresAt?: string;
}

// ─── Platform policy ─────────────────────────────────────────────────────
/** Canonical platform access mode mirrored from rezeis-admin Prisma enum. */
export type AccessMode =
  | 'PUBLIC'
  | 'INVITED'
  | 'PURCHASE_BLOCKED'
  | 'REG_BLOCKED'
  | 'RESTRICTED';

export interface PlatformPolicy {
  accessMode: AccessMode;
  rulesRequired: boolean;
  channelRequired: boolean;
  rulesLink: string;
  channelLink: string;
  defaultCurrency: string;
  /**
   * When true (default), a Telegram user without web login/password must set
   * them before entering the cabinet. When false, Telegram alone suffices.
   */
  requireTelegramWebCredentials?: boolean;
  /** «Восстановление пароля по ссылке подписки» (operator switch). Absent → OFF:
   *  a panel without the field has no subscription-recovery endpoint either. */
  subscriptionLinkRecovery?: boolean;
  /** «Регистрация по e-mail» — the operator's switch. Absent → OFF: a panel
   *  that sends no field cannot register an address either, so the form keeps
   *  its login and no e-mail field. */
  emailRegistration?: boolean;
  /**
   * Not the panel's field: the cabinet's API adds it to `/platform-policy`. `true`
   * only when the panel announced `panel.login-recovery` in the version poll, i.e.
   * it takes a login alone; anything else (absent, an older cabinet API, a panel
   * that said nothing) is `false`, and the recovery screen keeps asking for the
   * subscription link beside the login, which an older panel requires.
   */
  subscriptionRecoveryByLogin?: boolean;
}

// ─── Devices (HWID) ───────────────────────────────────────────────────────
//
// Wire shape of `GET /api/v1/devices` and
// `GET /api/v1/devices/subscription/:id`, which reiwa's BFF forwards verbatim
// from rezeis-admin's `mapHwidDevice` projection. Keep this honest about what
// the panel actually sends: a field typed as always-present that never arrives
// is how `(data as any)?.devices` went unnoticed in the first place.
export interface HwidDevice {
  hwid: string;
  platform: string | null;
  osVersion: string | null;
  deviceModel: string | null;
  userAgent: string | null;
  createdAt: string;
  lastSeenAt: string | null;
  /**
   * Not emitted by the panel projection — `mapHwidDevice` sends `deviceModel`.
   * Optional (not removed) because the devices page still reads it first, and
   * switching that page to `deviceModel` would change what a customer sees on
   * a SUCCESSFUL read.
   */
  deviceName?: string | null;
  /** Not emitted by the panel projection; rows are keyed by `hwid`. */
  id?: string;
}

export interface DevicesResponse {
  devices: HwidDevice[];
  /**
   * Panel-reported device count. Defensive upstream (falls back to
   * `devices.length`) and absent on older payloads, so treat it as optional
   * and never as a substitute for the rows.
   */
  total?: number;
}

// ─── All subscriptions ───────────────────────────────────────────────────
export interface AllSubscriptionsResponse {
  subscriptions: Subscription[];
}

// ─── Promo activations ───────────────────────────────────────────────────
export interface PromoActivation {
  id: string;
  /** Snapshot of the activated promocode string. */
  code: string;
  rewardType: string;
  rewardValue: number | null;
  /** When the user activated the coupon. */
  activatedAt: string | null;
  /** Absolute expiry of the coupon (operator-picked); null = no deadline. */
  expiresAt: string | null;
  /** Whether the parent promocode is still enabled. */
  promocodeIsActive: boolean;
}

export interface PromoActivationsResponse {
  activations: PromoActivation[];
  total: number;
  page: number;
  limit: number;
}

// ─── Referral Rewards ────────────────────────────────────────────────────
export interface ReferralReward {
  id: string;
  type: string;
  value: number;
  isIssued: boolean;
  createdAt: string;
}

export interface ReferralRewardsResponse {
  rewards: ReferralReward[];
  total: number;
  page: number;
  limit: number;
}

// ─── Public config ─────────────────────────────────────────────────────────
export interface PublicConfig {
  buttons: Array<{
    id: string;
    emoji: string;
    label: string;
    visible: boolean;
    order: number;
    style: string;
    onePerRow: boolean;
  }>;
  visual: {
    welcomeMessage: string;
    botDescription: string;
    supportUsername: string;
    channelUsername: string;
    subscriptionInfoFormat: "full" | "compact" | "minimal";
  };
  /**
   * Exactly the switches the panel ships (`InternalBotConfigFeaturesInterface`).
   * The four dead constants that stood here were removed from the payload on
   * 06.12.2026 (completeness `cabinet-bot` C2) — and `renewButtonEnabled` was
   * added on 10.12.2026, when «Продлить» got the switch «Карта бота» needed.
   */
  features: {
    referralsEnabled: boolean;
    miniAppEnabled: boolean;
    renewButtonEnabled: boolean;
  };
  botEmojis: Record<string, { unicode: string; tgEmojiId: string }>;
}
