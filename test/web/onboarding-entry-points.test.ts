import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { stripComments } from '../support/source-scan.js';

/**
 * HOW A SUBSCRIBER GETS INTO «ЗНАКОМСТВО» — by hand, and only by hand.
 *
 * The four-step page at `/onboarding` was wired into the shell as a first-run
 * redirect in the previous wave: `shouldShowFirstRunIntro(session)` sent a
 * customer whose session said `onboardingCompleted === false` there instead of
 * the dashboard. That is exactly the customer the dashboard's spotlight tour
 * auto-starts for, and the page marked the same flag on «Готово»/«Пропустить»
 * — so the tour could not start for anybody who had just activated a trial,
 * and `/onboarding` itself became a dead end with a flag write.
 *
 * The owner's decision: first run goes to the dashboard, as before; the page
 * stays reachable by a Settings row next to «Обучение заново»; and the page
 * never writes the tour's flag.
 *
 * This is a source scan on purpose. The defect is a WIRING one — a gate in the
 * shell and a flag write in a page — and a rendered assertion would have to
 * mock the session, the shell, the router and the flag request to say the same
 * thing. What it costs is that a rename of the flag's writer would pass; what
 * it buys is that nobody can quietly put the redirect back.
 */

function source(relative: string): string {
  return stripComments(
    readFileSync(new URL(`../../web/src/${relative}`, import.meta.url), 'utf8'),
    relative,
  );
}

const shell = source('components/layout/stealth-layout.tsx');
const page = source('features/onboarding/onboarding-page.tsx');
const settings = source('features/settings/settings-page.tsx');

describe('the first run lands on the dashboard', () => {
  it('the protected shell no longer redirects to /onboarding', () => {
    // THE wiring this file exists for. Both halves are checked: no import of a
    // gate and no `Navigate` to the page, so a rename of the helper cannot
    // sneak the redirect back in under a different name. (The shell still
    // imports the tour's own provider, which is a different thing.)
    expect(shell).not.toContain('shouldShowFirstRunIntro');
    expect(shell).not.toContain('/onboarding${next}');
    expect(shell).not.toContain('first-run-intro');
  });

  it('the other gates keep their redirects', () => {
    // ANTI-VACUITY: the removal above must not have taken the credential gates
    // with it — the shell still has to send an unclaimed Telegram user to
    // `/claim`, a signed-out one to `/bootstrap`, and so on.
    expect(shell).toContain('`/bootstrap${next}`');
    expect(shell).toContain('`/claim${next}`');
    expect(shell).toContain('`/finish-setup${next}`');
    expect(shell).toContain('`/change-password${next}`');
  });
});

describe('the page is a read, not a gate', () => {
  it('never marks the onboarding tour seen', () => {
    // `onboardingCompleted` is the tour's own flag (`hooks/use-onboarding-tour`):
    // writing it here is what silenced the first-run tour. The page leaves the
    // cabinet exactly the way it was found.
    expect(page).not.toContain('setOnboardingCompleted');
    expect(page).not.toContain('onboardingCompleted');
  });

  it('returns to the dashboard when finished or skipped', () => {
    expect(page).toContain("navigate('/dashboard', { replace: true })");
  });
});

describe('the way in is a Settings row', () => {
  it('a row next to «Обучение заново» opens the page', () => {
    expect(settings).toContain('settings.onboardingPage');
    expect(settings).toContain('navigate("/onboarding")');
    // The replay row stays: the tour's second run, after the trial's first one.
    expect(settings).toContain('settings.replayTutorial');
    expect(settings).toContain('replayTour()');
  });
});
