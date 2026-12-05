/**
 * Push namespace — Web Push subscribe / unsubscribe used by the SPA
 * service worker.
 *
 * `getPublicKey()` returns the operator-configured VAPID public key
 * the SPA hands to the PushManager during subscription. Empty string
 * means push is disabled (no keys configured) and the SPA should
 * hide its push opt-in UI.
 */
import type { AdminTransport } from '../transport.js';

export interface WebPushSubscriptionPayload {
  readonly endpoint: string;
  readonly keys: {
    readonly p256dh: string;
    readonly auth: string;
  };
}

export interface PushPublicKeyResult {
  readonly publicKey: string;
}

/**
 * One browser bound to the account, as «Устройства с push» lists it.
 * No `endpoint`: the panel deliberately sends only its host (a push endpoint
 * is a capability URL — whoever holds it can send to that browser).
 */
export interface PushSubscriptionSummary {
  readonly id: string;
  readonly userAgent: string | null;
  readonly endpointHost: string | null;
  readonly createdAt: string;
  readonly lastSeenAt: string;
  readonly failureCount: number;
}

export class PushNamespace {
  constructor(private readonly transport: AdminTransport) {}

  getPublicKey(): Promise<PushPublicKeyResult> {
    return this.transport.request<PushPublicKeyResult>(
      'GET',
      '/api/internal/push/public-key',
    );
  }

  subscribe(
    userId: string,
    subscription: WebPushSubscriptionPayload,
    userAgent?: string,
  ): Promise<{ success: boolean }> {
    return this.transport.request<{ success: boolean }>(
      'POST',
      '/api/internal/push/subscribe',
      { userId, subscription, userAgent },
    );
  }

  unsubscribe(userId: string, endpoint: string): Promise<{ success: boolean }> {
    return this.transport.request<{ success: boolean }>(
      'POST',
      '/api/internal/push/unsubscribe',
      { userId, endpoint },
    );
  }

  /** The browser list the cabinet's «Устройства с push» shows. */
  listSubscriptions(userId: string): Promise<{ subscriptions: readonly PushSubscriptionSummary[] }> {
    return this.transport.request<{ subscriptions: readonly PushSubscriptionSummary[] }>(
      'GET',
      `/api/internal/push/subscriptions?userId=${encodeURIComponent(userId)}`,
    );
  }

  /** Remove one of the user's own subscriptions by id. */
  removeSubscription(userId: string, subscriptionId: string): Promise<{ success: boolean }> {
    return this.transport.request<{ success: boolean }>(
      'DELETE',
      `/api/internal/push/subscriptions/${encodeURIComponent(subscriptionId)}?userId=${encodeURIComponent(userId)}`,
    );
  }
}
