import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { Tags } from "lucide-react";

import { useBranding } from "@/lib/branding-provider";
import { DEFAULT_ENTRY_SETTINGS } from "@/lib/entry-settings";
import { cn } from "@/lib/utils";

/**
 * «Тарифы» on the entry screens — to the public catalogue (`/tariffs`), only
 * when the operator shows tariffs to guests («Показывать тарифы гостям»).
 * Drawn like the guest-support capsule beside it, and `null` when off, so a
 * screen can place it without leaving a gap.
 */
export function GuestTariffsLink({ className }: { className?: string } = {}) {
  const { t } = useTranslation();
  const entry = useBranding().entry ?? DEFAULT_ENTRY_SETTINGS;
  if (!entry.showTariffs) return null;
  return (
    <Link
      to="/tariffs"
      data-testid="guest-tariffs-link"
      className={cn(
        "inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-1.5 text-xs text-muted-foreground backdrop-blur-xl transition-colors hover:border-(--brand-ink)/40 hover:text-foreground",
        className,
      )}
    >
      <Tags className="h-3.5 w-3.5" />
      {t("publicTariffs.entry")}
    </Link>
  );
}
