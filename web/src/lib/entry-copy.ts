/**
 * The heading and the line under it on an entry screen — the operator's own
 * copy from «Экран входа» when it is set, the cabinet's translated text
 * otherwise.
 *
 * ONE reader for BOTH screens on purpose. The panel promises its texts «на
 * входе и регистрации» (`rezeis-admin/web/src/i18n/ru.ts`, «Экран входа»),
 * and until this file existed `/sign-in` read `entry.title` while `/register`
 * drew `t('register.title')` — so an operator who typed a heading saw it on
 * one of the two screens the same switch promises.
 */
import type { EntrySettings } from "./entry-settings";

/** The heading of an entry screen: the operator's, else the caller's own. */
export function entryTitle(
  entry: Pick<EntrySettings, "title">,
  fallback: string,
): string {
  return entry.title ?? fallback;
}

/** The line under the heading; `showSubtitle` is the caller's own gate. */
export function entrySubtitle(
  entry: Pick<EntrySettings, "subtitle">,
  fallback: string,
): string {
  return entry.subtitle ?? fallback;
}
