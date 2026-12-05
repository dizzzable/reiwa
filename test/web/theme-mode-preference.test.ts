import { describe, expect, it } from 'vitest';

import { resolveThemeModePreference } from '../../web/src/lib/theme-mode-preference.js';

/**
 * B3 (cabinet half) — the light/dark choice follows the ACCOUNT.
 *
 * The choice lived in `localStorage` only, so the same customer on a second
 * device (or in another browser) fell back to the operator's default while the
 * language they chose followed them everywhere. The panel stores it now
 * (`users.theme_mode`, `PATCH /me/theme-mode`); the per-browser copy stays the
 * fast path, and an older panel simply sends nothing.
 */

describe('resolveThemeModePreference', () => {
  it('prefers this browser copy — it is the local, instant record', () => {
    expect(resolveThemeModePreference('light', 'dark')).toBe('light');
    expect(resolveThemeModePreference('dark', 'light')).toBe('dark');
  });

  it("falls back to the account's copy on another device", () => {
    expect(resolveThemeModePreference(null, 'light')).toBe('light');
    expect(resolveThemeModePreference(null, 'dark')).toBe('dark');
  });

  it('answers "nothing chosen" when neither record has a value', () => {
    // An older panel, or a fresh browser: the operator's default applies.
    expect(resolveThemeModePreference(null, null)).toBeNull();
  });
});
