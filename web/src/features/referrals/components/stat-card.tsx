/**
 * StatCard
 * ────────
 * Tappable card showing a single stat value with icon and label.
 * Used in the 3-column (referral) or 4-column (partner) grid.
 * Matches the design reference (dark glass card, icon top-left, value large).
 */

import { motion } from "motion/react";
import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

interface StatCardProps {
  icon: LucideIcon;
  iconColor?: string;
  value: string | number;
  label: string;
  sublabel?: string;
  onClick?: () => void;
  className?: string;
}

export function StatCard({
  icon: Icon,
  iconColor = "var(--brand-ink)",
  value,
  label,
  sublabel,
  onClick,
  className,
}: StatCardProps) {
  return (
    <motion.button
      whileTap={{ scale: 0.96 }}
      onClick={onClick}
      className={cn(
        "flex min-w-0 flex-col items-start gap-2 rounded-2xl border border-[var(--color-border-soft)] bg-[var(--color-surface)] p-3.5 text-left transition-colors hover:bg-[var(--color-surface-high)]",
        className,
      )}
    >
      <div
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
        style={{ backgroundColor: `color-mix(in oklab, ${iconColor} 15%, transparent)` }}
      >
        <Icon className="h-4 w-4" style={{ color: iconColor }} />
      </div>
      <div className="w-full min-w-0">
        <p className="truncate text-lg font-bold text-[var(--brand-foreground)]"><span key={value} className="inline-block max-w-full truncate align-bottom tabular-nums" data-number-change="">{value}</span></p>
        <p className="text-[11px] leading-tight text-[var(--brand-muted-foreground)]">
          {label}
        </p>
        {sublabel && (
          <p className="mt-0.5 text-[10px] leading-tight text-[var(--brand-muted-foreground)]">
            {sublabel}
          </p>
        )}
      </div>
    </motion.button>
  );
}
