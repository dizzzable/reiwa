/**
 * Subscription namespace — single active sub, all subs, action policy,
 * quote, upgrade options, trial.
 */
import { apiClient } from "./transport.js";
import type {
  ActionPolicy,
  AllSubscriptionsResponse,
  RenewalOptions,
  Subscription,
  SubscriptionQuote,
} from "@/types/api";

export const getSubscription = () =>
  apiClient.get<Subscription | null>("/subscription").then((r) => r.data);

export const getActionPolicy = (subscriptionId?: string) =>
  apiClient
    .post<ActionPolicy>("/subscription/action-policy", {
      ...(subscriptionId ? { subscriptionId } : {}),
    })
    .then((r) => r.data);

export const getQuote = (
  planId: string | number,
  durationDays: number,
  gatewayType: string,
  purchaseType: "NEW" | "ADDITIONAL" | "RENEW" | "UPGRADE" | "TRIAL" = "NEW",
  subscriptionId?: number | string,
) =>
  apiClient
    .post<SubscriptionQuote>("/subscription/quote", {
      planId,
      durationDays,
      gatewayType,
      purchaseType,
      ...(subscriptionId !== undefined ? { subscriptionId } : {}),
    })
    .then((r) => r.data);

export const getAllSubscriptions = async (options?: { signal?: AbortSignal }) => {
  const { data } = await apiClient.get<AllSubscriptionsResponse>("/subscriptions/all", {
    signal: options?.signal,
  });
  if (!Array.isArray(data?.subscriptions)) throw new Error("Invalid subscription list");
  return data;
};

/**
 * Self-service deletion of one of the user's own subscriptions. Final and
 * non-refundable: the server revokes the Remnawave profile and soft-deletes
 * the row. The SPA should refresh subscription/device queries on success.
 */
export const deleteSubscription = (subscriptionId: string) =>
  apiClient
    .delete<{ deleted: true }>(`/subscription/${subscriptionId}`)
    .then((r) => r.data);

/**
 * × on «Не получилось подключиться?». Recorded by the panel, so the banner does
 * not come back on another device; the caller hides it first and does not wait.
 *
 * `{ dismissed: false }` is not a failure the customer can act on — a panel that
 * predates the banner has nothing to record it in — and the route answers it
 * with a 200. No body: the customer comes from the session, never from here.
 */
export const dismissConnectHelp = (subscriptionId: string) =>
  apiClient
    .post<{ dismissed: boolean }>(
      `/subscription/${encodeURIComponent(subscriptionId)}/connect-help/dismiss`,
    )
    .then((r) => r.data);

/**
 * Whether one subscription's VPN profile is online right now — the guided
 * connect walk's poll. Returned untyped: `features/connect/wizard/connection-watch.ts`
 * re-reads it fail-closed, and anything it cannot vouch for means "cannot tell".
 */
export const getSubscriptionConnection = (subscriptionId: string, signal?: AbortSignal) =>
  apiClient
    .get<unknown>(`/subscription/${encodeURIComponent(subscriptionId)}/connection`, { signal })
    .then((r) => r.data);

/**
 * Lists the user's renewable subscriptions with per-item renewal pricing.
 * Pass the selected `gatewayType` for an accurate combined total; omit it
 * for an indicative price using the default-resolved gateway. `subscriptionIds`
 * narrows pricing to a chosen subset (used on the review step).
 */
export const getRenewalOptions = (input?: {
  subscriptionIds?: (string | number)[];
  gatewayType?: string;
  durations?: { subscriptionId: string; days: number }[];
  plans?: { subscriptionId: string; planId: string }[];
}) =>
  apiClient
    .post<RenewalOptions>("/subscription/renewal-options", {
      ...(input?.subscriptionIds ? { subscriptionIds: input.subscriptionIds } : {}),
      ...(input?.gatewayType ? { gatewayType: input.gatewayType } : {}),
      ...(input?.durations && input.durations.length > 0
        ? { durations: input.durations }
        : {}),
      ...(input?.plans && input.plans.length > 0 ? { plans: input.plans } : {}),
    })
    .then((r) => r.data);

export interface UpgradePlanOption {
  id: string;
  name: string;
  tag: string | null;
  type: string;
  trafficLimit: number | null;
  deviceLimit: number;
  durations: { id: string; days: number }[];
}

export interface UpgradeOptions {
  subscriptionId: string;
  plans: UpgradePlanOption[];
  warnings: { code: string; message: string }[];
}

/** Upgrade target plans (+ durations) for a subscription. */
export const getUpgradeOptions = (subscriptionId: string, gatewayType?: string) =>
  apiClient
    .post<UpgradeOptions>("/subscription/upgrade-options", {
      subscriptionId,
      ...(gatewayType ? { gatewayType } : {}),
    })
    .then((r) => r.data);

// ── Trial sub-flow ───────────────────────────────────────────────────────────
export const getTrialEligibility = () =>
  apiClient.get("/subscription/trial/eligibility").then((r) => r.data);

export interface TrialActivationResult {
  activated: boolean;
  subscriptionId?: string;
  reason?: string;
}

export const activateTrial = () =>
  apiClient
    .post<TrialActivationResult>("/subscription/trial")
    .then((r) => r.data);
