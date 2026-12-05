import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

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

const PANEL_POLICY = readFileSync(
  new URL('../../../rezeis/rezeis-admin/src/modules/auth/utils/login-policy.util.ts', import.meta.url),
  'utf8',
);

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
  it('the panel’s own constants are 3 and 64', () => {
    expect(PANEL_POLICY).toContain('minLength: 3');
    expect(PANEL_POLICY).toContain('maxLength: 64');
    expect(LOGIN_MIN_LENGTH).toBe(3);
    expect(LOGIN_MAX_LENGTH).toBe(64);
  });

  it('the panel allows a dot, and so do both cabinet copies', () => {
    expect(PANEL_POLICY).toContain('/^[A-Za-z0-9._-]+$/');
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
