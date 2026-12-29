import { useQuery } from "@tanstack/react-query";
import { getContestIndicators, getWheel } from "@/lib/api-client";
import { getQuests } from "@/lib/api-client/quests";
import { isReadDenied } from "@/lib/read-failure";
import type { Branding } from "@/types/branding";

const badgeRead = {
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
  retry: false,
} as const;

/** A single visible dot. Reuse the same cached data as the full actions,
 * stop on the first reward and never poll collapsed controls. */
export default function ActivityIndicator({ actions }: {
  actions: NonNullable<Branding["headerActions"]>;
}) {
  const wantsQuests = actions.includes("quests");
  const quests = useQuery({
    ...badgeRead, queryKey: ["quests"], queryFn: getQuests,
    enabled: wantsQuests, staleTime: 30_000,
  });
  const earned = wantsQuests && quests.isSuccess && quests.data.quests.some(q => q.claimable);
  const wantsWheel = !earned && actions.includes("wheel") &&
    (!wantsQuests || (!quests.isPending && !isReadDenied(quests.error)));
  const wheel = useQuery({
    ...badgeRead, queryKey: ["wheel"], queryFn: getWheel,
    enabled: wantsWheel, staleTime: 60_000,
  });
  const spin = wantsWheel && wheel.isSuccess && wheel.data.enabled && wheel.data.canSpin;
  const wantsContests = !earned && !spin && actions.includes("contests") &&
    (!wantsQuests || (!quests.isPending && !isReadDenied(quests.error))) &&
    (!wantsWheel || (!wheel.isPending && !isReadDenied(wheel.error)));
  const contests = useQuery({
    ...badgeRead, queryKey: ["contests", "icon"], queryFn: getContestIndicators,
    enabled: wantsContests, staleTime: 60_000,
  });
  const open = wantsContests && contests.isSuccess &&
    contests.data.some(c => c.status === "ACTIVE" && !c.entered && c.closed === null);
  if (!earned && !spin && !open) return null;
  return <span data-ready-reward="" aria-hidden className="absolute right-1 top-1 size-2 rounded-full bg-(--brand-ink)" />;
}
