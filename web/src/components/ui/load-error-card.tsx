/**
 * LoadErrorCard
 * ─────────────
 * Inline "we could not load this, it's ours and it's temporary" card with a
 * retry affordance. Lifted verbatim from the FAQ page's load-failure block
 * (`faq-page.tsx`) so screens that must distinguish "the read failed" from
 * "there is nothing here" share ONE look instead of growing a new one each
 * time.
 *
 * Retry calls TanStack Query's `refetch`; `pending` disables the button while
 * a refetch is in flight so an impatient tap cannot queue requests at a panel
 * that is already down. Backoff itself stays where the app configures it
 * (`lib/query-client.ts`) — this component adds none.
 */
import { useTranslation } from "react-i18next";
import { LoaderCircle, AlertTriangle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface LoadErrorCardProps {
  readonly title: string;
  readonly body: string;
  readonly retryLabel: string;
  readonly onRetry: () => void;
  readonly pending?: boolean;
  readonly className?: string;
}

export function LoadErrorCard({
  title,
  body,
  retryLabel,
  onRetry,
  pending = false,
  className,
}: LoadErrorCardProps) {
  return (
    <div
      role="status"
      className={cn(
        "rounded-[var(--radius-card)] border border-(--color-border-soft) bg-(--color-surface-high) p-4 text-left",
        className,
      )}
    >
      <div className="flex flex-wrap items-start gap-3">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-(--brand-ink-text)" aria-hidden="true" />
        <div className="min-w-0 flex-[1_1_10rem]">
          <p className="text-sm font-medium text-(--brand-foreground)">{title}</p>
          <p className="mt-1 text-xs leading-relaxed text-(--brand-muted-foreground)">{body}</p>
        </div>
        <Button
          type="button"
          size="sm"
          onClick={onRetry}
          disabled={pending}
          className="ml-auto min-h-10 rounded-[var(--radius-item)] border-(--color-border-soft) bg-(--brand-primary) text-(--brand-primary-fg) hover:bg-(--brand-primary) hover:text-(--brand-primary-fg) hover:brightness-110"
        >
          {pending && <LoaderCircle aria-hidden className="size-4 motion-safe:animate-spin" />}
          {retryLabel}
        </Button>
      </div>
    </div>
  );
}

export function ReadFailure({
  hasData = false,
  pending,
  onRetry,
  className,
}: {
  readonly hasData?: boolean;
  readonly pending?: boolean;
  readonly onRetry: () => void;
  readonly className?: string;
}) {
  const { t } = useTranslation();
  return (
    <LoadErrorCard
      title={t(hasData ? "readFailure.refresh" : "readFailure.load")}
      body={t(hasData ? "readFailure.cached" : "readFailure.retryHint")}
      retryLabel={t("common.retry")}
      onRetry={onRetry}
      pending={pending}
      className={className}
    />
  );
}
