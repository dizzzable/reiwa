import type { i18n } from 'i18next';

export const STORAGE_KEY = 'reiwa_locale';

export function chooseLocale(lang: 'en' | 'ru', instance: i18n): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    /* ignore */
  }
  void instance.changeLanguage(lang);
}

/**
 * One language the cabinet can answer in, as the switcher draws it.
 *
 * `flag` is the two-letter code `FlagIcon` renders — a symbol, not a language
 * code (`ru` → `RU`, `en` → `GB`). `labelKey` is the dictionary entry that
 * names it in the CURRENT language.
 */
export interface LanguageOption {
  readonly code: 'ru' | 'en';
  readonly flag: 'RU' | 'GB';
  readonly labelKey: 'common.languageRu' | 'common.languageEn';
}

/** Every language this bundle actually carries. */
const LANGUAGE_OPTIONS: readonly LanguageOption[] = [
  { code: 'ru', flag: 'RU', labelKey: 'common.languageRu' },
  { code: 'en', flag: 'GB', labelKey: 'common.languageEn' },
];

/**
 * The languages the switcher offers, from the operator's own list.
 *
 * The panel's `locales` is the operator's promise about this cabinet, and the
 * switcher used to ignore it and draw exactly two options (`RU`, `GB`) — so an
 * operator who listed one language saw a choice they had switched off, and one
 * who listed a third saw it nowhere.
 *
 * The list is INTERSECTED with the languages this bundle carries, not passed
 * through: `locales/<lang>.override.json` only rewrites the two existing
 * dictionaries, so an option for a third language would switch the interface to
 * English under a foreign flag. That is the one thing worse than not offering
 * it. A list naming none of them (an older panel, an unreadable config) falls
 * back to the cabinet's own two rather than leaving the reader with no way to
 * change language at all.
 */
export function languageOptionsFor(locales: readonly string[]): readonly LanguageOption[] {
  const offered = LANGUAGE_OPTIONS.filter((option) => locales.includes(option.code));
  return offered.length > 0 ? offered : LANGUAGE_OPTIONS;
}
