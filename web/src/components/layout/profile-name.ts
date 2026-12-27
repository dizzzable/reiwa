import type { ReiwaSession } from "@/types/api";

export function profileName(session: ReiwaSession) {
  return session.name?.trim() || session.username || session.webAccount?.login || "";
}
