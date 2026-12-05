import { describe, expect, it } from 'vitest';

import { nextNotificationsPage } from '../../web/src/lib/notifications-paging.js';

/**
 * B2 (cabinet half) — the notification feed pages instead of ending at fifty.
 *
 * The panel took the first fifty rows with no `skip`, the BFF dropped the
 * `page`/`limit` the cabinet already sent, and the screen drew whatever came
 * back. The ledger had the same shape and is fixed on the same pattern; this
 * file pins the INFINITE-LIST decision, including the fallback for a panel that
 * sends no `total` at all.
 */

const page = (
  count: number,
  extra: { total?: number; page?: number } = {},
): { notifications: unknown[]; total?: number; page?: number } => ({
  notifications: Array.from({ length: count }, (_, index) => ({ id: `n-${index}` })),
  ...extra,
});

describe('nextNotificationsPage', () => {
  it('asks for the next page while rows remain', () => {
    expect(nextNotificationsPage(page(20, { total: 45, page: 1 }), 1, 20, 20)).toBe(2);
    expect(nextNotificationsPage(page(20, { total: 45, page: 2 }), 2, 40, 20)).toBe(3);
  });

  it('stops when everything is loaded', () => {
    expect(nextNotificationsPage(page(5, { total: 45, page: 3 }), 3, 45, 20)).toBeUndefined();
  });

  it('stops on an empty page, whatever the totals say', () => {
    expect(nextNotificationsPage(page(0, { total: 999 }), 1, 20, 20)).toBeUndefined();
  });

  it('without `total` (an older panel), a full page means "probably more"', () => {
    expect(nextNotificationsPage(page(20, { page: 1 }), 1, 20, 20)).toBe(2);
    expect(nextNotificationsPage(page(7), 1, 7, 20)).toBeUndefined();
  });

  it('trusts the page number the panel echoes over its own count', () => {
    // The panel clamps `limit`, so a caller cannot assume page N is N*size rows.
    expect(nextNotificationsPage(page(50, { total: 500, page: 4 }), 1, 50, 100)).toBe(5);
  });
});
