/**
 * Paging for the notification feed.
 *
 * The panel answers `{ notifications, total, page, limit }`; React Query's
 * infinite list needs the next page number or nothing. Kept out of the page
 * component so the rule — and the fallback for a panel older than `total` — can
 * be tested without rendering a screen.
 */

export interface NotificationsPageLike {
  readonly notifications: readonly unknown[];
  /** Rows behind the filter, every page together. Absent from an older panel. */
  readonly total?: number;
  /** This page's own number, echoed by the panel. Absent from an older panel. */
  readonly page?: number;
}

/**
 * The next page number, or `undefined` when the feed has ended.
 *
 * `rowsLoaded` is every row already in hand, and `pagesLoaded` is how many pages
 * that took — the panel echoes neither `page` (when it is old) nor a consistent
 * size (it clamps `limit`), so the caller's own count is the reliable one.
 *
 * With `total` the answer is exact. Without it, a FULL page is taken as
 * "probably more": the next request either answers or comes back empty, which
 * costs one round trip and never hides a notification.
 */
export function nextNotificationsPage(
  lastPage: NotificationsPageLike,
  pagesLoaded: number,
  rowsLoaded: number,
  pageSize: number,
): number | undefined {
  const next = (lastPage.page ?? pagesLoaded) + 1;
  if (lastPage.notifications.length === 0) return undefined;
  const total = lastPage.total;
  if (typeof total === "number") {
    return rowsLoaded < total ? next : undefined;
  }
  return lastPage.notifications.length === pageSize ? next : undefined;
}
