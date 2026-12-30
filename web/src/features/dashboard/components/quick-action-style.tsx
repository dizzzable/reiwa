import { ChevronRight } from 'lucide-react'

export const activityTile = 'activity-tile relative flex w-full min-w-0 items-center gap-3 rounded-[var(--radius-card)] border border-(--color-border-soft) bg-(--color-surface) p-4 text-start text-(--brand-foreground) motion-safe:transition-colors hover:border-(--brand-ink)/40 focus-visible:outline-2 focus-visible:outline-(--brand-ink)'

export function TileText({ label, detail, progress }: { label: string; detail: string; progress?: number }) {
  return <>
    <span className="min-w-0 flex-1 self-stretch content-center [overflow-wrap:anywhere]">
      <span className="block text-sm font-semibold leading-snug">{label}</span>
      <span className="mt-1 block text-xs leading-snug text-(--brand-muted-foreground)">{detail}</span>
      {progress !== undefined && <span aria-hidden className="mt-2 block h-1 overflow-hidden rounded-full bg-(--color-surface-high)">
        <span className="block h-full rounded-full bg-(--brand-ink) motion-safe:transition-[width]"
          style={{ width: Math.min(100, Math.max(0, progress * 100)) + '%' }} />
      </span>}
    </span>
    <ChevronRight className="activity-chevron size-4 shrink-0 text-(--brand-muted-foreground)" aria-hidden />
  </>
}
