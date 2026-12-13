import type { NotificationsResponse } from "@/types/api";

export function supportUnreadByTicket(feed?: NotificationsResponse): Map<string, number> {
  if (feed?.unreadSupportByTicket) return new Map(Object.entries(feed.unreadSupportByTicket));
  // Older panels only return the events on this page.
  const counts = new Map<string, number>();
  for (const event of feed?.notifications ?? []) {
    const id = event.payload?.ticketId;
    if (event.type !== "support_reply" || event.readAt || typeof id !== "string" || !id) continue;
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

export function supportUnreadTotal(feed?: NotificationsResponse): number {
  if (!feed?.unreadSupportByTicket) {
    return (feed?.notifications ?? []).filter(n => n.type === "support_reply" && !n.readAt).length;
  }
  return Object.values(feed.unreadSupportByTicket).reduce((sum, n) => sum + n, 0);
}
