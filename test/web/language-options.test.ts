// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';

import { languageOptionsFor } from '../../web/src/i18n/i18n.js';

/**
 * C2 — the language switcher is drawn from the operator's `locales`.
 *
 * The panel sends `locales` in the public config, the cabinet read it only to
 * pick a DEFAULT, and the switcher then drew exactly two hardcoded options
 * (`RU`, `GB`). An operator who listed one language saw a choice they had
 * switched off; one who listed a third saw it nowhere.
 *
 * The list is INTERSECTED with the dictionaries the bundle carries, not passed
 * through: `locales/<lang>.override.json` only rewrites the two existing
 * dictionaries, so an option for a third language would switch the interface to
 * English under a foreign flag.
 */

describe('the language options follow the operator', () => {
  it('offers both shipped languages when the operator lists both', () => {
    const options = languageOptionsFor(['ru', 'en']);
    expect(options.map((option) => option.code)).toEqual(['ru', 'en']);
    expect(options.map((option) => option.flag)).toEqual(['RU', 'GB']);
  });

  it('offers only the language the operator allows', () => {
    expect(languageOptionsFor(['en']).map((option) => option.code)).toEqual(['en']);
    expect(languageOptionsFor(['ru']).map((option) => option.code)).toEqual(['ru']);
  });

  it('never offers a language the bundle has no dictionary for', () => {
    const options = languageOptionsFor(['de', 'ru']);
    expect(options.map((option) => option.code)).toEqual(['ru']);
    expect(options.some((option) => option.code === ('de' as never))).toBe(false);
  });

  it('falls back to the cabinet own two when the list names none of them', () => {
    // An older panel, or a config the guard could not read: no switcher at all
    // would be worse than the cabinet's own pair.
    expect(languageOptionsFor(['de']).map((option) => option.code)).toEqual(['ru', 'en']);
    expect(languageOptionsFor([]).map((option) => option.code)).toEqual(['ru', 'en']);
  });
});
