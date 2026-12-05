import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { stripComments } from '../support/source-scan.js';

/**
 * A1 — the operator's «Фон экранов входа» reaches EVERY entry screen.
 *
 * `branding.authBackground` was read by `components/ui/entry-background.tsx`
 * alone, and `EntryBackground` stood on four screens; the other entry screens
 * drew the built-in `<NetworkBg>` and ignored the operator's photo or clip
 * entirely. The panel's own promise names sign-in, registration AND password
 * recovery («Фото или клип за формами входа, регистрации и восстановления
 * пароля», `rezeis-admin/web/src/i18n/ru.ts`), so at least `recover*` was a
 * broken promise, and the remaining entry screens looked like a different
 * product from the one behind them.
 *
 * These are source-text contracts (the pattern `entry-screen-ios-contract.test.ts`
 * already uses): the invariant is which component a screen mounts, and rendering
 * eight route components would need the whole router/query/i18n/branding stack to
 * assert less.
 */

const AUTH = new URL('../../web/src/features/auth/', import.meta.url);
const UI = new URL('../../web/src/components/ui/', import.meta.url);

function source(url: URL): string {
  return stripComments(readFileSync(url, 'utf8'), url.pathname);
}

/** Every entry screen that used to draw the built-in backdrop. */
const SCREENS = [
  'sign-in-page',
  'register-page',
  'recover-page',
  'recover-subscription-page',
  'reset-password-page',
  'change-password-page',
  'claim-page',
  'finish-setup-page',
  'tma-bootstrap-page',
  'web-home-page',
];

describe('the operator background covers every entry screen', () => {
  for (const name of SCREENS) {
    it(`${name}: mounts <EntryBackground> and no bare <NetworkBg>`, () => {
      const text = source(new URL(`${name}.tsx`, AUTH));
      expect(text).toContain('EntryBackground');
      expect(text).not.toContain('NetworkBg');
    });
  }

  it('the splash outside the auth folder mounts it too', () => {
    const channelGate = source(
      new URL('../../web/src/features/channel-gate/channel-gate-screen.tsx', import.meta.url),
    );
    expect(channelGate).toContain('EntryBackground');
    expect(channelGate).not.toContain('NetworkBg');
  });

  it('the wrapper still falls back to the built-in backdrop when the operator set none', () => {
    const entryBackground = source(new URL('entry-background.tsx', UI));
    expect(entryBackground).toContain('resolveEntryBackground');
    expect(entryBackground).toContain('<NetworkBg');
  });
});
