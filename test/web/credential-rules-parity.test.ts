import { existsSync, readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  CANONICAL_FIXTURE,
  CANONICAL_FIXTURE_DIGEST,
  digestDriftMessage,
  digestOf,
  EMPTY_ARRAY_DIGEST,
  EMPTY_INPUT_DIGEST,
  EMPTY_OBJECT_DIGEST,
  LOGIN_POLICY_SURFACE,
} from '../support/panel-parity-digest.js';
import { PANEL_LOGIN_POLICY } from '../support/panel-parity-manifest.js';
import { PANEL_REPO_PATH, hasPanelRepo } from './panel-modules.js';
import {
  LOGIN_MAX_LENGTH,
  LOGIN_MIN_LENGTH,
  LOGIN_PATTERN,
  validateLoginName,
  validateNewPassword,
} from '../../web/src/features/auth/credential-rules.js';
import {
  LOGIN_MAX_LENGTH as BFF_LOGIN_MAX_LENGTH,
  LOGIN_MIN_LENGTH as BFF_LOGIN_MIN_LENGTH,
  LOGIN_PATTERN as BFF_LOGIN_PATTERN,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  loginProblem,
} from '../../src/api/lib/credential-policy.js';

/**
 * C1 — one login/password policy, and it is the PANEL's.
 *
 * The cabinet accepted a login of 3–32 characters without a dot, and a password
 * up to 128. The panel accepts 3–64 of `A-Za-z0-9._-` and passwords 8–256
 * (`modules/auth/utils/login-policy.util.ts`, the web-auth DTOs). So the cabinet
 * refused a login the panel would take — a login its own claim screen documents
 * as existing ("which may be longer / contain dots from an earlier claim") — and
 * a manager-generated password over 128 characters could not be set anywhere.
 *
 * This file holds the three copies together: the browser's, the BFF's, and the
 * panel's own source. The panel is a different repository on purpose — the
 * cabinet ships independently, and this is the only place the numbers can be
 * compared.
 */

const PANEL_POLICY_FILE = `${PANEL_REPO_PATH}src/modules/auth/utils/login-policy.util.ts`;
const hasPanelPolicy = existsSync(PANEL_POLICY_FILE);

/**
 * SHA-256 of the canonical form of `PANEL_LOGIN_POLICY`.
 *
 * Identical to `LOGIN_POLICY_DIGEST` in `rezeis-admin/test/reiwa-parity-digest.spec.ts`,
 * which computes it from the panel's LIVE `loginPolicy`. This file used to read
 * the panel's source out of a sibling checkout and failed outright where there
 * is none — in this repository's CI, always. Changing this line is a
 * two-repository change; the failure message says how.
 */
const LOGIN_POLICY_DIGEST = '30d50db1b34608fbd6726ca894eba993fa69e29123a1537d7657842616347185';

describe('the browser and the BFF agree with each other', () => {
  it('a login is 3–64 characters of letters, digits, dot, hyphen, underscore', () => {
    expect(LOGIN_MIN_LENGTH).toBe(BFF_LOGIN_MIN_LENGTH);
    expect(LOGIN_MAX_LENGTH).toBe(BFF_LOGIN_MAX_LENGTH);
    expect(LOGIN_PATTERN.source).toBe(BFF_LOGIN_PATTERN.source);
    expect(validateLoginName('a.b-c_d')).toBeNull();
    expect(loginProblem('a.b-c_d')).toBeNull();
  });

  it('a password is 8–256 characters, and the limits are the same on both sides', () => {
    expect(PASSWORD_MIN_LENGTH).toBe(8);
    expect(PASSWORD_MAX_LENGTH).toBe(256);
    expect(validateNewPassword('x'.repeat(256))).toBeNull();
    expect(validateNewPassword('x'.repeat(257))).toBe('tooLong');
    expect(validateNewPassword('x'.repeat(7))).toBe('tooShort');
  });
});

describe('the browser and the BFF agree with the PANEL', () => {
  it('states the panel policy digest before computing it, over something', () => {
    expect(LOGIN_POLICY_DIGEST).toBe('30d50db1b34608fbd6726ca894eba993fa69e29123a1537d7657842616347185');
    expect(digestOf(CANONICAL_FIXTURE)).toBe(CANONICAL_FIXTURE_DIGEST);
    // NON-VACUITY: a manifest that lost its numbers hashes to something stable too.
    expect(PANEL_LOGIN_POLICY.maxLength).toBeGreaterThan(PANEL_LOGIN_POLICY.minLength);
    expect(PANEL_LOGIN_POLICY.patternSource.length).toBeGreaterThan(5);
    for (const vacuous of [EMPTY_INPUT_DIGEST, EMPTY_OBJECT_DIGEST, EMPTY_ARRAY_DIGEST]) {
      expect(LOGIN_POLICY_DIGEST, 'the pinned digest is the digest of nothing').not.toBe(vacuous);
    }
    const computed = digestOf(PANEL_LOGIN_POLICY);
    expect(computed, digestDriftMessage(LOGIN_POLICY_SURFACE, computed, 'reiwa')).toBe(LOGIN_POLICY_DIGEST);
  });

  it('says which panel it compares against', () => {
    console.info(
      hasPanelPolicy
        ? `credential rules parity: also reading the panel at ${PANEL_POLICY_FILE}`
        : `credential rules parity: no sibling checkout at ${PANEL_REPO_PATH} — comparing against the committed manifest (pinned by LOGIN_POLICY_DIGEST)`,
    );
    if (hasPanelRepo) {
      expect(
        hasPanelPolicy,
        `the rezeis-admin checkout is at ${PANEL_REPO_PATH} but ${PANEL_POLICY_FILE} is not — it moved, and the live comparison is skipping`,
      ).toBe(true);
    }
  });

  it.skipIf(!hasPanelPolicy)('the manifest still matches the LIVE panel source, when the sibling is here', () => {
    const source = readFileSync(PANEL_POLICY_FILE, 'utf8');
    expect(source).toContain(`minLength: ${PANEL_LOGIN_POLICY.minLength}`);
    expect(source).toContain(`maxLength: ${PANEL_LOGIN_POLICY.maxLength}`);
    expect(source).toContain(`/${PANEL_LOGIN_POLICY.patternSource}/${PANEL_LOGIN_POLICY.patternFlags}`);
  });

  it('the panel’s own constants are 3 and 64', () => {
    expect(PANEL_LOGIN_POLICY.minLength).toBe(3);
    expect(PANEL_LOGIN_POLICY.maxLength).toBe(64);
    expect(LOGIN_MIN_LENGTH).toBe(3);
    expect(LOGIN_MAX_LENGTH).toBe(64);
  });

  it('the panel allows a dot, and so do both cabinet copies', () => {
    expect(PANEL_LOGIN_POLICY.patternSource).toBe('^[A-Za-z0-9._-]+$');
    expect(new RegExp(PANEL_LOGIN_POLICY.patternSource).test('first.last')).toBe(true);
    expect(validateLoginName('first.last')).toBeNull();
    expect(loginProblem('first.last')).toBeNull();
    expect(validateLoginName('first last')).toBe('invalidChars');
  });

  it('a login the panel would take is not refused for being long or dotted', () => {
    const longest = 'a'.repeat(60) + '.log';
    expect(longest).toHaveLength(64);
    expect(validateLoginName(longest)).toBeNull();
    expect(loginProblem(longest)).toBeNull();
    expect(validateLoginName(`${longest}in`)).toBe('tooLong');
  });
});
