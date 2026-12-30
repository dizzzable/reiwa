import type { QuestCabinetItem } from "@/lib/api-client/quests";

// A provider can be turned off after completion. Never strand an earned reward.
export function availableQuests(quests: QuestCabinetItem[], emailEnabled: boolean | undefined) {
  return emailEnabled ? quests : quests.filter(q => q.type !== "LINK_EMAIL" || q.claimable);
}
