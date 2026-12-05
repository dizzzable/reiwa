import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

/**
 * D4 (cabinet half) — the subscriber can SEE the devices that receive push.
 *
 * «Уведомления» had one switch, and it could only ever describe the browser it
 * was drawn in: push still going to an old phone, or to a browser no longer
 * used, was invisible here and could not be removed. The list and the removal
 * are served by the BFF (`/push/subscriptions`), scoped to the session's own
 * account; the panel sends only the endpoint's HOST, never the capability URL.
 *
 * The panel side is pinned in `rezeis-admin/test/internal-user-push-subscriptions.spec.ts`.
 */

const PAGE = readFileSync(
  new URL('../src/features/settings/notifications-settings-page.tsx', import.meta.url),
  'utf8',
);
const CLIENT = readFileSync(new URL('../src/lib/api-client/push.ts', import.meta.url), 'utf8');

describe('«Устройства с push»', () => {
  it('is drawn on the notifications settings screen', () => {
    expect(PAGE).toContain('<PushDevicesSection />');
    expect(PAGE).toContain('t("notifications.pushDevicesTitle")');
  });

  it('lists what the BFF answers and removes one by id', () => {
    expect(PAGE).toContain('getPushSubscriptions');
    expect(PAGE).toContain('removePushSubscription');
    expect(PAGE).toContain('remove.mutate(row.id)');
    expect(CLIENT).toContain('"/push/subscriptions"');
    expect(CLIENT).toContain('`/push/subscriptions/${encodeURIComponent(subscriptionId)}`');
  });

  it('shows the host and the last sighting, not the endpoint', () => {
    expect(PAGE).toContain('row.endpointHost');
    expect(PAGE).toContain('t("notifications.pushDevicesLastSeen"');
    // The endpoint itself must never be part of the summary the page renders.
    expect(CLIENT).toContain('readonly endpointHost: string | null;');
    expect(CLIENT).not.toContain('readonly endpoint: string;\n  readonly createdAt');
  });
});
