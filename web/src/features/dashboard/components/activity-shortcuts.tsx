import { QuestsIcon } from "./quests-icon";
import { ContestsIcon } from "./contests-icon";
import { WheelIcon } from "./wheel-icon";

export default function ActivityShortcuts({ action, labeled = false, includeHistory = false }: {
  action: "quests" | "wheel" | "contests";
  labeled?: boolean;
  includeHistory?: boolean;
}) {
  switch (action) {
    case "quests": return <QuestsIcon labeled={labeled} />;
    case "wheel": return <WheelIcon labeled={labeled} />;
    case "contests": return <ContestsIcon labeled={labeled} includeHistory={includeHistory} />;
    default: return null;
  }
}
