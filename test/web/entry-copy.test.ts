import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { entrySubtitle, entryTitle } from '../../web/src/lib/entry-copy.js';
import { DEFAULT_ENTRY_SETTINGS } from '../../web/src/lib/entry-settings.js';
import { stripComments } from '../support/source-scan.js';

/**
 * P2 (audit `contract.md`, finding 1) — the operator's «Заголовок» and
 * «Подпись» of «Экран входа» reach the REGISTRATION screen too.
 *
 * The panel promises those texts «на входе и регистрации»; `/sign-in` read
 * `entry.title` / `entry.subtitle`, `/register` drew its own translated heading
 * and ignored both. One reader now, used by both screens.
 *
 * The unit tests pin the precedence; the source contract keeps a later edit from
 * quietly reverting `register-page.tsx` to `t('register.title')`.
 */

describe('entry copy precedence', () => {
  it("uses the operator's own text when one is set", () => {
    const entry = { ...DEFAULT_ENTRY_SETTINGS, title: 'Вход в Winger', subtitle: 'VPN за 30 секунд' };
    expect(entryTitle(entry, 'Войти')).toBe('Вход в Winger');
    expect(entrySubtitle(entry, 'Описание кабинета')).toBe('VPN за 30 секунд');
  });

  it('keeps the cabinet text when the operator left the field empty', () => {
    expect(entryTitle(DEFAULT_ENTRY_SETTINGS, 'Войти')).toBe('Войти');
    expect(entrySubtitle(DEFAULT_ENTRY_SETTINGS, 'Описание кабинета')).toBe('Описание кабинета');
  });
});

describe('both screens read the same copy', () => {
  const AUTH = new URL('../../web/src/features/auth/', import.meta.url);

  function source(name: string): string {
    const url = new URL(`${name}.tsx`, AUTH);
    return stripComments(readFileSync(url, 'utf8'), url.pathname);
  }

  for (const [name, fallbackTitle] of [
    ['sign-in-page', 'auth.signInTitle'],
    ['register-page', 'register.title'],
  ] as const) {
    it(`${name}: heading and subtitle come from entry-copy`, () => {
      const text = source(name);
      expect(text).toContain('entryTitle(entry');
      expect(text).toContain('entrySubtitle(entry');
      expect(text).toContain(fallbackTitle);
    });
  }

  it('register no longer draws the raw translated title as its h1', () => {
    expect(source('register-page')).not.toContain("<h1 className=\"text-2xl font-bold text-[color:var(--brand-foreground)]\">{t('register.title')}</h1>");
  });
});
