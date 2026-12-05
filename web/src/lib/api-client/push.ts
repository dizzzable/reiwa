/**
 * Web-push namespace — VAPID public key + subscribe / unsubscribe.
 *
 * The SPA caller should always go through `lib/push.ts` rather than
 * these primitives directly — that wrapper handles permission
 * negotiation, base64 conversion, and PushManager subscription on
 * top of these endpoints.
 */
import { apiClient } from "./transport.js";

export interface PushPublicKeyResponse {
  readonly publicKey: string;
}

export interface PushSubscribePayload {
  readonly endpoint: string;
  readonly keys: { readonly p256dh: string; readonly auth: string };
  readonly userAgent?: string;
}

export interface PushUnsubscribePayload {
  readonly endpoint: string;
}

export const getPushPublicKey = () =>
  apiClient.get<PushPublicKeyResponse>("/push/public-key").then((r) => r.data);

export const pushSubscribe = (payload: PushSubscribePayload) =>
  apiClient.post<{ success: boolean }>("/push/subscribe", payload).then((r) => r.data);

export const pushUnsubscribe = (payload: PushUnsubscribePayload) =>
  apiClient.post<{ success: boolean }>("/push/unsubscribe", payload).then((r) => r.data);

/**
 * One browser bound to the account, as «Устройства с push» lists it.
 *
 * No endpoint: a push endpoint is a capability URL (whoever holds it can send
 * to that browser), so the BFF and the panel send only its host.
 */
export interface PushSubscriptionSummary {
  readonly id: string;
  readonly userAgent: string | null;
  readonly endpointHost: string | null;
  readonly createdAt: string;
  readonly lastSeenAt: string;
  readonly failureCount: number;
}

/**
 * Every browser this account has push enabled in — not just the one this page
 * runs in. The single switch in «Уведомления» could only ever describe the
 * current browser, so a push arriving on an old phone was invisible here.
 */
export const getPushSubscriptions = () =>
  apiClient
    .get<{ subscriptions: PushSubscriptionSummary[] }>("/push/subscriptions")
    .then((r) => r.data);

/** Remove one of the account's own subscriptions (scoped by the BFF session). */
export const removePushSubscription = (subscriptionId: string) =>
  apiClient
    .delete<{ success: boolean }>(`/push/subscriptions/${encodeURIComponent(subscriptionId)}`)
    .then((r) => r.data);
