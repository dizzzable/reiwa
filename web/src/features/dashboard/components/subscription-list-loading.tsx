import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { LoaderCircle } from "lucide-react";

interface Props {
  onRefresh: () => void;
  onRetry: () => void;
}

// Mounted only while the list is unknown. Reserve the card's space immediately,
// but don't flash a loader for fast reads or delay a response to finish motion.
export function SubscriptionListLoading({ onRefresh, onRetry }: Props) {
  const { t } = useTranslation();
  const [phase, setPhase] = useState<"pending" | "loading" | "sync" | "slow" | "timeout">("pending");

  useEffect(() => {
    const timers = [
      window.setTimeout(() => setPhase("loading"), 200),
      window.setTimeout(() => {
        setPhase("sync");
        onRefresh();
      }, 10_000),
      window.setTimeout(() => setPhase("slow"), 15_000),
      window.setTimeout(onRefresh, 20_000),
      window.setTimeout(() => setPhase("timeout"), 30_000),
    ];
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [onRefresh]);

  return (
    <div
      data-subscriptions-pending=""
      className="flex h-[190px] flex-col items-center justify-center gap-3 px-5 text-center @sm:h-[210px]"
    >
      {phase !== "pending" && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-[var(--radius-pill)] border border-(--color-border-soft) bg-(--color-surface-high) px-4 py-2 text-sm text-(--brand-muted-foreground) motion-safe:animate-in motion-safe:fade-in motion-safe:duration-150"
        >
          {phase !== "timeout" && (
            <LoaderCircle aria-hidden className="size-4 shrink-0 text-(--brand-primary) motion-safe:animate-spin" />
          )}
          {t(`subscriptionLoading.${phase}`)}
        </div>
      )}
      {phase === "timeout" && (
        <button
          type="button"
          onClick={onRetry}
          className="w-full rounded-[var(--radius-item)] bg-(--brand-primary) px-4 py-3 text-sm font-semibold text-(--brand-primary-fg) focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          {t("common.retry")}
        </button>
      )}
    </div>
  );
}
