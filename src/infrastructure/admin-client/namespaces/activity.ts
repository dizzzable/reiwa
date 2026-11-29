/**
 * Activity namespace — transactions ledger + notification inbox (list,
 * unread count, mark-one-read, mark-all-read). The bot dashboard and
 * the SPA notifications drawer both consume from here.
 *
 * Identity: accepts a `UserIdentity` ({ userId?, telegramId? }). The
 * upstream resolves either to the canonical reiwa_id, so web-only users
 * (no Telegram) get their feeds too.
 */
import type { AdminTransport } from '../transport.js';
import type { UserIdentity } from './subscription.js';

export interface AddOnEntitlementActivityItem {
  readonly id: string;
  readonly subscriptionId: string;
  readonly addOnId: string | null;
  readonly receiptName: string;
  readonly type: 'EXTRA_TRAFFIC' | 'EXTRA_DEVICES';
  readonly valuePerUnit: number;
  readonly quantity: number;
  readonly lifetime: 'UNTIL_NEXT_RESET' | 'UNTIL_SUBSCRIPTION_END';
  readonly state: string;
  readonly currency: string;
  readonly totalAmount: string;
  readonly purchasedAt: string;
  readonly activatedAt: string | null;
  readonly expiresAt: string | null;
  /**
   * Which bound ends it: Remnawave's traffic reset, or the end of the
   * subscription; `null` for a row with no end. Absent from a panel that
   * predates it. Passed through as the panel sends it — this route parses
   * nothing, so the SPA reads the panel's own values.
   */
  readonly endsBound?: 'reset' | 'subscription_end' | null;
  /** The reset instant a reset-bound add-on ends at (ISO) — the moment shown; `null` otherwise. */
  readonly resetAt?: string | null;
  /**
   * The part of a subscription of two parts this traffic was bought for;
   * absent for a subscription of one part, for devices and from an older
   * panel. Passed through like the rest — «Мои опции» reads it softly.
   */
  readonly targetPart?: 'primary' | 'secondary';
}

export interface AddOnEntitlementsResponse {
  readonly entitlements: readonly AddOnEntitlementActivityItem[];
  /** The operator's «Часовой пояс» (IANA) these dates are shown in; `null` = UTC. Absent from an older panel. */
  readonly displayTimeZone?: string | null;
}

function identityQuery(identity: UserIdentity): string {
  if (typeof identity.userId === 'string' && identity.userId.length > 0) {
    return `userId=${encodeURIComponent(identity.userId)}`;
  }
  if (typeof identity.telegramId === 'string' && identity.telegramId.length > 0) {
    return `telegramId=${encodeURIComponent(identity.telegramId)}`;
  }
  return '';
}

function identityBody(identity: UserIdentity): Record<string, unknown> {
  if (typeof identity.userId === 'string' && identity.userId.length > 0) {
    // Match GET semantics: the current web-session identity is canonical.
    // Never combine it with a possibly stale legacy Telegram cookie on a
    // state-changing request.
    return { userId: identity.userId };
  }
  if (typeof identity.telegramId === 'string' && identity.telegramId.length > 0) {
    return { telegramId: identity.telegramId };
  }
  return {};
}

export class ActivityNamespace {
  constructor(private readonly transport: AdminTransport) {}

  getTransactions(identity: UserIdentity): Promise<unknown> {
    return this.transport.request(
      'GET',
      `/api/internal/user/transactions?${identityQuery(identity)}`,
    );
  }

  getAddOnEntitlements(identity: UserIdentity): Promise<AddOnEntitlementsResponse> {
    return this.transport.request<AddOnEntitlementsResponse>(
      'GET',
      `/api/internal/user/add-on-entitlements?${identityQuery(identity)}`,
    );
  }

  getNotifications(identity: UserIdentity): Promise<unknown> {
    return this.transport.request(
      'GET',
      `/api/internal/user/notifications?${identityQuery(identity)}`,
    );
  }

  /**
   * The subscriber's own notification switches. `available` comes back with
   * them so the cabinet renders only the switches THIS panel honours — a
   * cabinet a release ahead would otherwise draw a control the panel cannot
   * act on, which is the defect this pair was written to end.
   */
  getNotificationPrefs(identity: UserIdentity): Promise<unknown> {
    return this.transport.request(
      'GET',
      `/api/internal/user/notifications/preferences?${identityQuery(identity)}`,
    );
  }

  updateNotificationPrefs(identity: UserIdentity, prefs: unknown): Promise<unknown> {
    return this.transport.request('POST', '/api/internal/user/notifications/preferences', {
      ...identityBody(identity),
      prefs,
    });
  }

  getUnreadCount(identity: UserIdentity): Promise<unknown> {
    return this.transport.request(
      'GET',
      `/api/internal/user/notifications/unread-count?${identityQuery(identity)}`,
    );
  }

  markAllRead(identity: UserIdentity): Promise<unknown> {
    return this.transport.request(
      'POST',
      '/api/internal/user/notifications/read-all',
      identityBody(identity),
    );
  }

  markRead(identity: UserIdentity, notificationId: string): Promise<unknown> {
    return this.transport.request(
      'POST',
      `/api/internal/user/notifications/${encodeURIComponent(notificationId)}/read`,
      identityBody(identity),
    );
  }
}
