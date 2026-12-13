import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { useBranding } from "@/lib/branding-provider";
import type { Subscription } from "@/types/api";
import { SubscriptionCreationMotion } from "./subscription-creation-motion";
import { resolveSubscriptionCardVisual } from "./subscription-card-visual";

interface Props {
  /** Undefined means no answer; null is a confirmed empty list. */
  first: Subscription | null | undefined;
  firstDevice?: string | null;
  onComplete: () => void;
  onRefresh: () => void;
  onRetry: () => void;
}

export function SubscriptionListLoading({ first, firstDevice, onComplete, onRefresh, onRetry }: Props) {
  const { t } = useTranslation();
  const { branding } = useBranding();
  const visual = useMemo(() => resolveSubscriptionCardVisual(branding, 0), [branding]);
  const [phase, setPhase] = useState<"loading" | "sync" | "slow" | "timeout">("loading");
  const answered = first !== undefined;

  // One deadline per visit/explicit retry. Automatic retries join a slow
  // in-flight read instead of restarting it.
  useEffect(() => {
    if (answered) return;
    const timers = [
      window.setTimeout(() => {
        setPhase("sync");
        onRefresh();
      }, 10_000),
      window.setTimeout(() => setPhase("slow"), 15_000),
      window.setTimeout(onRefresh, 20_000),
      window.setTimeout(() => setPhase("timeout"), 30_000),
    ];
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [answered, onRefresh]);

  const failed = !answered && phase === "timeout";
  const loading = t("subscriptionLoading.loading");
  const error = t("subscriptionLoading.timeout");
  return (
    <div className="px-5">
      <SubscriptionCreationMotion
        visual={visual}
        backendReady={answered}
        readySubscription={first ?? null}
        firstDevice={firstDevice}
        planName={t("bottomNav.subscriptions")}
        failed={failed}
        labels={{
          badge: failed ? t("subscriptionLoading.unavailable") : t("common.loading"),
          creating: loading,
          calibrating: loading,
          waiting: phase === "sync" ? t("subscriptionLoading.sync") : loading,
          longWaiting: t("subscriptionLoading.slow"),
          ready: t("subscriptionLoading.ready"),
          failed: error,
          failedHint: error,
        }}
        onSequenceComplete={onComplete}
        onStageChange={(stage) => {
          // Empty portfolios have no real card to hand off to.
          if (first === null && stage === "waiting") onComplete();
        }}
      />
      {failed && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-3 w-full rounded-[var(--radius-item)] bg-(--brand-primary) px-4 py-3 text-sm font-semibold text-(--brand-primary-fg) focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          {t("common.retry")}
        </button>
      )}
    </div>
  );
}
