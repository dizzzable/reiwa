import { describe, expect, it } from 'vitest';

import { profileStatusOf } from '../../web/src/lib/profile-status.js';

/**
 * B6 — the profile header says what the panel says.
 *
 * `settings-page.tsx` read `const statusText = t("settings.statusActive")` with
 * no source at all, so a blocked account was told «Активен» on the one card that
 * should have said otherwise, and the registration date and last activity the
 * panel already sends were never shown.
 */

const CREATED = '2025-03-01T09:00:00.000Z';
const SEEN = '2026-12-04T18:20:00.000Z';

describe('profileStatusOf', () => {
  it('shows the active wording and both dates for a normal session', () => {
    expect(profileStatusOf({ isBlocked: false, createdAt: CREATED, lastSeenAt: SEEN })).toEqual({
      blocked: false,
      registeredAt: CREATED,
      lastSeenAt: SEEN,
    });
  });

  it('reports the block the panel reported', () => {
    expect(profileStatusOf({ isBlocked: true, createdAt: CREATED, lastSeenAt: null }).blocked).toBe(
      true,
    );
  });

  it('invents no dates for an older panel that sends none', () => {
    expect(profileStatusOf({})).toEqual({ blocked: false, registeredAt: null, lastSeenAt: null });
  });

  it('treats absent and blank values as absent', () => {
    expect(profileStatusOf({ createdAt: '', lastSeenAt: null })).toEqual({
      blocked: false,
      registeredAt: null,
      lastSeenAt: null,
    });
    expect(profileStatusOf(null)).toEqual({ blocked: false, registeredAt: null, lastSeenAt: null });
  });
});
