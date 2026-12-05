/**
 * Which brightness an entry screen starts in.
 *
 * The operator's policy decides WHETHER a choice exists at all
 * (`themeModePolicy: 'user-selectable'`). Where it does, the browser's own copy
 * wins — it is synchronous and belongs to this device — and the account's copy
 * is the fallback, which is what makes the choice follow the person to a second
 * device. A panel older than the column sends nothing, so the fallback is simply
 * absent and the behaviour is the local one again.
 */
import type { BrandingThemeMode } from "@/types/branding";

export function resolveThemeModePreference(
  stored: BrandingThemeMode | null,
  account: BrandingThemeMode | null,
): BrandingThemeMode | null {
  return stored ?? account;
}
