import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ArrowRightLeft, Layers, Trophy } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

import { QuestsDialog } from "@/features/dashboard/components/quests-icon";
import { useSession } from "@/hooks/use-session";
import type { ProfileNotice } from "@/lib/api-client/profile";
import { getQuests, type QuestCabinetItem } from "@/lib/api-client/quests";
import { getPointsExchangeOptions } from "@/lib/api-client/referrals";
import { useAccessMode } from "@/lib/use-access-mode";

const button = "flex min-h-11 min-w-0 flex-auto items-center gap-2 rounded-[var(--radius-pill)] border border-(--color-border-soft) bg-(--color-surface-high) px-4 py-2 text-start text-sm font-medium text-(--brand-foreground) focus-visible:outline-2";
const availability = { gcTime: 0, staleTime: 0, refetchInterval: 60_000, retry: false } as const;

export default function ProfileActions({ actions }: { actions: NonNullable<ProfileNotice["actions"]> }) {
  const { t } = useTranslation();
  const { session } = useSession();
  const { known, restricted, purchasesBlocked } = useAccessMode();
  const accountId = session?.id;
  if (!accountId || session?.isBlocked || !known || restricted) return null;

  // The package chooses only the order. The cabinet owns labels, destinations and eligibility.
  return (
    <div key={accountId} className="flex flex-wrap gap-2 pt-2 empty:hidden">
      {actions.map(action => {
        switch (action) {
          case "plans":
            return purchasesBlocked ? null : (
              <Link key={action} to="/plans" className={button}>
                <Layers aria-hidden className="size-4 shrink-0 text-(--brand-ink-text)" />
                {t("settings.extensionActions.plans")}
                <ArrowRight aria-hidden className="ms-auto size-4 shrink-0" />
              </Link>
            );
          case "exchange":
            return <ExchangeLink key={action} accountId={accountId} />;
          case "quests":
            return <QuestButton key={action} accountId={accountId} />;
        }
      })}
    </div>
  );
}

function ExchangeLink({ accountId }: { accountId: string }) {
  const { t } = useTranslation();
  const query = useQuery({
    ...availability,
    queryKey: ["points-exchange-options", "extension", accountId],
    queryFn: async () => {
      const options = await getPointsExchangeOptions();
      return options.exchangeEnabled === true && options.types.some(type => type.enabled === true && type.available === true);
    },
  });
  if (!query.isFetchedAfterMount || query.isError || query.isPaused || !query.data) return null;
  return (
    <Link to="/referrals/exchange" className={button}>
      <ArrowRightLeft aria-hidden className="size-4 shrink-0 text-(--brand-ink-text)" />
      {t("settings.extensionActions.exchange")}
      <ArrowRight aria-hidden className="ms-auto size-4 shrink-0" />
    </Link>
  );
}

function QuestButton({ accountId }: { accountId: string }) {
  const query = useQuery({
    ...availability,
    queryKey: ["quests", "extension", accountId],
    queryFn: async () => (await getQuests()).quests,
  });
  if (!query.isFetchedAfterMount || query.isError || query.isPaused || !query.data?.length) return null;
  return <AvailableQuests quests={query.data} />;
}

function AvailableQuests({ quests }: { quests: QuestCabinetItem[] }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <QuestsDialog open={open} onOpenChange={setOpen} quests={quests}>
      <button type="button" className={button}>
        <Trophy aria-hidden className="size-4 shrink-0 text-(--brand-ink-text)" />
        {t("settings.extensionActions.quests")}
      </button>
    </QuestsDialog>
  );
}
