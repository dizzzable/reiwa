/**
 * The panel has words for everything the cabinet's guard can refuse.
 *
 * Since 24.09.2026 the cabinet takes a branding save field by field and tells
 * the panel which fields it kept at their previous value, by the guard's key
 * and reason code (`src/infrastructure/public-config/delivery-report.ts`). The
 * branding page turns those into the operator's words
 * (`rezeis-admin/web/src/features/branding/branding-delivery-fields.ts`). A
 * field or a reason added here without words there still shows — as a raw key
 * or a generic "not accepted" — so nothing breaks; this is what makes it
 * visible before an operator sees the raw key.
 *
 * Cross-repository, and no longer a laptop-only guard. This file used to load
 * the panel module by absolute path and SKIP where the sibling checkout was
 * absent — which, in reiwa's CI, is always. The panel's half now lives in
 * `test/support/panel-parity-manifest.ts` (`PANEL_BRANDING_DELIVERY`), pinned
 * by `BRANDING_DELIVERY_DIGEST` below; its twin in
 * `rezeis-admin/test/reiwa-parity-digest.spec.ts` is computed from the panel's
 * LIVE file. Every comparison runs everywhere against the manifest; the
 * sibling, when present, is read as well and names the value that moved.
 */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { describe, expect, it } from 'vitest';

import { PUBLIC_CONFIG_CHECKED_FIELDS } from '../../src/application/ports/public-config-persistence.port.js';
import {
  BRANDING_DELIVERY_SURFACE,
  CANONICAL_FIXTURE,
  CANONICAL_FIXTURE_DIGEST,
  CANONICAL_FIXTURE_FORM,
  canonicalise,
  digestDriftMessage,
  digestOf,
  EMPTY_ARRAY_DIGEST,
  EMPTY_INPUT_DIGEST,
  EMPTY_OBJECT_DIGEST,
} from '../support/panel-parity-digest.js';
import { PANEL_BRANDING_DELIVERY } from '../support/panel-parity-manifest.js';
import { PANEL_REPO_PATH, hasPanelRepo } from './panel-modules.js';

interface PanelDeliveryFields {
  readonly BRANDING_DELIVERY_FIELD_LABELS: Readonly<Record<string, { readonly labelKey: string }>>;
  readonly BRANDING_DELIVERY_REASONS: readonly string[];
  readonly brandingDeliveryReasonText: (reason: string) => { readonly key: string };
}

const PANEL_FIELDS = `${PANEL_REPO_PATH}web/src/features/branding/branding-delivery-fields.ts`;
const hasPanelFields = existsSync(PANEL_FIELDS);

/**
 * SHA-256 of the canonical form of `PANEL_BRANDING_DELIVERY`.
 *
 * Identical to `BRANDING_DELIVERY_DIGEST` in
 * `rezeis-admin/test/reiwa-parity-digest.spec.ts`. Changing this line is a
 * two-repository change; the failure message says how.
 */
const BRANDING_DELIVERY_DIGEST =
  'b295e016cae1708e237b314a991e4ab96cc811c12039eca14db463ea21e6b373';

const guardSource = (): string =>
  readFileSync(
    fileURLToPath(new URL('../../src/application/ports/public-config-persistence.port.ts', import.meta.url)),
    'utf8',
  );

/** Every reason code the guard spells out, read from its source. */
function guardReasons(): string[] {
  const source = guardSource();
  const reasons = new Set<string>();
  for (const pattern of [
    /(?:inBranding|inRoot)\(\s*"[^"]+",\s*"([^"]+)"/g,
    /reject\(\s*(?:"[^"]*"|`[^`]*`|[A-Za-z_.[\]"]+),\s*"([^"]+)"/g,
  ]) {
    for (const match of source.matchAll(pattern)) reasons.add(match[1] as string);
  }
  return [...reasons].sort();
}

/**
 * The bounded reasons the guard BUILDS rather than spells — `too-many-entries[max=${…}]`
 * — with each interpolation replaced by a number, which is what reaches the
 * panel at run time.
 */
function guardBoundedTemplates(): string[] {
  const found = new Set<string>();
  for (const match of guardSource().matchAll(/`([a-z-]+\[[^`\r\n]*\$\{[^`\r\n]*\])`/g)) {
    found.add((match[1] as string).replace(/\$\{[^}]*\}/g, '20'));
  }
  return [...found].sort();
}

/** The reasons that carry their bounds (`out-of-range[0..24]`) are read apart, by pattern. */
const isBounded = (reason: string): boolean => reason.includes('[');

const boundedPatterns = (): readonly RegExp[] =>
  PANEL_BRANDING_DELIVERY.boundedReasonPatterns.map(({ source, flags }) => new RegExp(source, flags));

describe('the panel names what the cabinet did not take', () => {
  it('states the delivery digest before computing it, over something', () => {
    // THE ANSWER, restated — so editing the constant above to silence a
    // failure has to be done twice, in two places that read differently.
    expect(BRANDING_DELIVERY_DIGEST).toBe(
      'b295e016cae1708e237b314a991e4ab96cc811c12039eca14db463ea21e6b373',
    );
    expect(canonicalise(CANONICAL_FIXTURE)).toBe(CANONICAL_FIXTURE_FORM);
    expect(digestOf(CANONICAL_FIXTURE)).toBe(CANONICAL_FIXTURE_DIGEST);

    // NON-VACUITY: a manifest that lost a list hashes to something stable too.
    expect(PANEL_BRANDING_DELIVERY.fields.length).toBeGreaterThan(40);
    expect(PANEL_BRANDING_DELIVERY.reasons.length).toBeGreaterThan(25);
    expect(PANEL_BRANDING_DELIVERY.boundedReasonPatterns.length).toBe(2);
    for (const vacuous of [EMPTY_INPUT_DIGEST, EMPTY_OBJECT_DIGEST, EMPTY_ARRAY_DIGEST]) {
      expect(
        BRANDING_DELIVERY_DIGEST,
        'the pinned digest is the digest of nothing — this guard is hashing an empty input',
      ).not.toBe(vacuous);
    }

    const computed = digestOf(PANEL_BRANDING_DELIVERY);
    expect(computed, digestDriftMessage(BRANDING_DELIVERY_SURFACE, computed, 'reiwa')).toBe(
      BRANDING_DELIVERY_DIGEST,
    );
  });

  it('says which panel it compares against', () => {
    // Not a parity assertion: it names the mode of this run, and fails in the
    // one case where reading the manifest instead would be a lie — the
    // sibling is here but its file moved.
    console.info(
      hasPanelFields
        ? `branding delivery parity: also reading the panel at ${PANEL_FIELDS}`
        : `branding delivery parity: no sibling checkout at ${PANEL_REPO_PATH} — comparing against the committed manifest (pinned by BRANDING_DELIVERY_DIGEST)`,
    );
    if (hasPanelRepo) {
      expect(
        hasPanelFields,
        `the rezeis-admin checkout is at ${PANEL_REPO_PATH} but ${PANEL_FIELDS} is not — it moved, and the live comparison is skipping`,
      ).toBe(true);
    }
  });

  it('has a label for every field the guard judges, and none for a field it does not', () => {
    expect(PUBLIC_CONFIG_CHECKED_FIELDS.length).toBeGreaterThan(40);
    expect(
      [...PUBLIC_CONFIG_CHECKED_FIELDS].sort(),
      "the guard judges a field the panel has no label for, or the reverse — add the words in rezeis-admin's branding-delivery-fields.ts, regenerate PANEL_BRANDING_DELIVERY and update BRANDING_DELIVERY_DIGEST in BOTH repositories",
    ).toEqual(PANEL_BRANDING_DELIVERY.fields);
  });

  it('has plain words for every reason the guard gives', () => {
    const reasons = guardReasons();
    // Non-vacuity: the source scan found the guard's reasons at all.
    expect(reasons).toContain('not-a-hex-colour');
    expect(reasons.length).toBeGreaterThan(25);
    expect(
      reasons.filter((reason) => !isBounded(reason)),
      "the guard gives a reason the panel has no words for, or the reverse — add them in rezeis-admin's branding-delivery-fields.ts, regenerate PANEL_BRANDING_DELIVERY and update BRANDING_DELIVERY_DIGEST in BOTH repositories",
    ).toEqual(PANEL_BRANDING_DELIVERY.reasons);
  });

  it('gives every bounded reason in a form the panel can read its bounds out of', () => {
    const bounded = [...guardReasons().filter(isBounded), ...guardBoundedTemplates()];
    for (const reason of ['out-of-range[0.05..1]', 'out-of-range[0..24]', 'too-many-entries[max=20]']) {
      expect(bounded, 'the source scan lost a bounded reason').toContain(reason);
    }
    const patterns = boundedPatterns();
    expect(
      bounded.filter((reason) => !patterns.some((pattern) => pattern.test(reason))),
      'a bounded reason no panel pattern matches is shown to the operator as "not accepted", with its bounds lost',
    ).toEqual([]);
  });

  // THE LOCAL EXTRA — the only case here that skips, and only where reiwa is
  // checked out alone. It runs the panel's real reader over the cabinet's
  // reasons and names the value that differs; the digest above is the floor.
  it.skipIf(!hasPanelFields)('still matches the LIVE panel module, when the sibling is here', async () => {
    const panel = (await import(pathToFileURL(PANEL_FIELDS).href)) as PanelDeliveryFields;
    expect(Object.keys(panel.BRANDING_DELIVERY_FIELD_LABELS).sort()).toEqual(PANEL_BRANDING_DELIVERY.fields);
    expect([...panel.BRANDING_DELIVERY_REASONS].sort()).toEqual(PANEL_BRANDING_DELIVERY.reasons);
    for (const reason of [...guardReasons(), ...guardBoundedTemplates()]) {
      expect(panel.brandingDeliveryReasonText(reason).key, reason).not.toBe(
        'brandingPage.deliveryNotice.reasons.unknown',
      );
    }
  });
});
