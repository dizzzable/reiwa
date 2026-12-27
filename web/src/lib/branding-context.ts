import { createContext, useContext } from "react";
import { resolveEntrySettings, type EntrySettings } from "@/lib/entry-settings";
import { resolvePriceDisplay, type PriceDisplaySettings } from "@/lib/price-display";
import { DEFAULT_BRANDING, DEFAULT_PUBLIC_CONFIG, type Branding, type BrandingThemeMode, type CustomIcon } from "@/types/branding";

export interface BrandingContextValue {
  readonly branding: Branding;
  readonly locales: readonly string[];
  readonly defaultLocale: string;
  readonly defaultCurrency: string;
  readonly customIcons: CustomIcon[];
  readonly botUsername: string | null;
  readonly supportUsername: string | null;
  readonly emailEnabled: boolean;
  /**
   * «Экран входа»: the operator's composition of the sign-in and sign-up
   * screens. Always complete — `resolveEntrySettings` fills every field from
   * the shipped defaults, so a panel older than the section reads exactly like
   * an install that never touched it.
   */
  readonly entry: EntrySettings;
  /**
   * «Цены в кабинете»: the period total, or the effective monthly rate. Always
   * complete — a panel older than the switch reads as the shipped total.
   */
  readonly priceDisplay: PriceDisplaySettings;
  /** Effective representation of the operator-selected concept. */
  readonly themeMode: BrandingThemeMode;
  /** `true` only when the operator explicitly unlocked light/dark selection. */
  readonly canChooseThemeMode: boolean;
  /** Changes only light/dark for the selected concept; never its preset id. */
  readonly setThemeMode: (mode: BrandingThemeMode) => void;
  readonly isLoading: boolean;
}

export const BrandingContext = createContext<BrandingContextValue>({
  branding: DEFAULT_BRANDING,
  locales: DEFAULT_PUBLIC_CONFIG.locales,
  defaultLocale: DEFAULT_PUBLIC_CONFIG.defaultLocale,
  defaultCurrency: DEFAULT_PUBLIC_CONFIG.defaultCurrency,
  customIcons: DEFAULT_PUBLIC_CONFIG.customIcons,
  botUsername: DEFAULT_PUBLIC_CONFIG.botUsername ?? null,
  supportUsername: DEFAULT_PUBLIC_CONFIG.supportUsername ?? null,
  emailEnabled: DEFAULT_PUBLIC_CONFIG.emailEnabled ?? false,
  entry: resolveEntrySettings(undefined),
  priceDisplay: resolvePriceDisplay(undefined),
  themeMode: "dark",
  canChooseThemeMode: false,
  setThemeMode: () => undefined,
  isLoading: true,
});
export function useBranding(): BrandingContextValue {
  return useContext(BrandingContext);
}
