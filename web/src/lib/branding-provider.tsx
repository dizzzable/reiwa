import { StudioTheme } from '../components/reactbits/studio-theme';
/**
 * BrandingProvider
 * ─────────────────
 * Bootstraps the SPA with the operator-configured branding (palette, fonts,
 * card gradient, background effect) and the locale catalogue from
 * rezeis-admin (`/api/v1/public-config`).
 *
 * Behaviour:
 *  - Mounts the SPA immediately with a validated local snapshot when one is
 *    available, otherwise `DEFAULT_PUBLIC_CONFIG`, so the first paint is
 *    deterministic even offline.
 *  - Fetches `/public-config` via React Query in the background. On success,
 *    it patches CSS custom properties on `<html>`, switches the i18n language
 *    according to `defaultLocale` (only if the user hasn't already chosen one
 *    via the language switcher / localStorage), and re-renders consumers via
 *    context.
 *  - Caches the response for 5 minutes (matches the backend ETag TTL); reads
 *    are served from cache between mounts.
 */

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  useContext,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from "react";
import { useTranslation } from "react-i18next";

import { getReiwaPublicConfig, updateThemeMode } from "@/lib/api-client";
import { fetchSessionOrNull, SESSION_QUERY_KEY, SESSION_STALE_TIME_MS } from "@/hooks/use-session";
import {
  readInitialPublicConfig,
  writePublicConfigSnapshot,
} from "@/lib/public-config-snapshot";
import {
  BOOT_SCREEN_MAX_MS,
  DEFAULTS_PAINT_MESSAGE,
  DEFAULTS_PAINT_REPORT_AFTER_MS,
  publicConfigRefetchInBackground,
  publicConfigRefetchInterval,
  selectBrandingProviderConfig,
  shouldPersistPublicConfig,
  shouldRefetchOnReturn,
  shouldReportDefaultsPaint,
  shouldShowBootScreen,
} from "@/lib/branding-provider-policy";
import { reportClientError } from "@/lib/client-error-reporter";
import { documentTitleOf } from "@/lib/document-title";
import { resolveThemeModePreference } from "@/lib/theme-mode-preference";
import { resolveEntrySettings, type EntrySettings } from "@/lib/entry-settings";
import { resolvePriceDisplay, type PriceDisplaySettings } from "@/lib/price-display";
import {
  DEFAULT_BRANDING,
  DEFAULT_PUBLIC_CONFIG,
  type Branding,
  type BrandingThemeMode,
  type CustomIcon,
  type PublicConfig,
  resolveBrandingThemeMode,
} from "@/types/branding";
import { applyBrandingToDocument } from "@/lib/branding-document";

interface BrandingContextValue {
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

const BrandingContext = createContext<BrandingContextValue>({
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

const LOCALE_STORAGE_KEY = "reiwa_locale";
const THEME_MODE_STORAGE_PREFIX = "reiwa_theme_mode";

interface ThemeModePreference {
  readonly key: string | null;
  readonly mode: BrandingThemeMode | null;
}

function themeModeStorageKey(branding: Branding): string | null {
  const presetId = branding.themePresetId?.trim();
  if (!presetId || (presetId !== "reiwa" && !presetId.startsWith("concept-"))) return null;
  return `${THEME_MODE_STORAGE_PREFIX}:${presetId}:${branding.themePresetVersion ?? 1}`;
}

function readStoredThemeMode(key: string | null): BrandingThemeMode | null {
  if (!key || typeof window === "undefined") return null;
  try {
    const value = window.localStorage.getItem(key);
    return value === "light" || value === "dark" ? value : null;
  } catch {
    return null;
  }
}

export function BrandingProvider({ children }: PropsWithChildren) {
  const { i18n, t } = useTranslation();
  // What the first render starts from: the copy the API wrote into this
  // document, else this browser's own saved copy (`public-config-snapshot.ts`).
  // The document's copy is what lets a FIRST visit start in the operator's
  // identity — the browser snapshot exists only from the second.
  const [snapshot] = useState(readInitialPublicConfig);
  const queryClient = useQueryClient();
  // With no copy at all, the page waits on a neutral screen rather than
  // painting the built-in «Reiwa» — for at most `BOOT_SCREEN_MAX_MS`.
  const [bootWindowOver, setBootWindowOver] = useState(false);
  useEffect(() => {
    if (snapshot !== null) return;
    const timer = window.setTimeout(() => setBootWindowOver(true), BOOT_SCREEN_MAX_MS);
    return () => window.clearTimeout(timer);
  }, [snapshot]);
  const bootPossible = snapshot === null && !bootWindowOver;

  const {
    data,
    dataUpdatedAt,
    isError,
    isLoading,
    isPlaceholderData,
    isSuccess,
    refetch,
  } = useQuery<PublicConfig>({
    queryKey: ["public-config"],
    queryFn: getReiwaPublicConfig,
    staleTime: 5 * 60_000,
    gcTime: 30 * 60_000,
    // NO in-query retries. This is not a reduction in effort, it is the
    // difference between retrying and hanging.
    //
    // React Query's retryer sleeps for the retry delay and then asks
    // `canContinue()`, which is
    //
    //   focusManager.isFocused() && (networkMode === "always" || onlineManager.isOnline()) && canRun()
    //
    // (`@tanstack/query-core/.../retryer.js`), and `focusManager.isFocused()`
    // is `document.visibilityState !== "hidden"`. When that reads `hidden` the
    // retryer does not fail — it PARKS, in `fetchStatus: "paused"`, and only a
    // focus or online EVENT can release it. Note the focus term is outside the
    // `networkMode` parenthesis: no query option can opt out of it.
    //
    // Parked is worse than failed in every direction that matters here:
    //   - `status` stays `pending`, so `isError` never becomes true and
    //     `shouldReportDefaultsPaint` below can never fire — the cabinet paints
    //     the built-in Reiwa identity and reports nothing;
    //   - `isPlaceholderData` stays true, so `isLoading` never clears;
    //   - and it cannot be restarted. `Query.fetch()` on a parked query returns
    //     the parked promise (`query.js`, `else if (this.#retryer) { … return
    //     this.#retryer.promise }`), so the poll below and the `refetch()` in
    //     the return listener both resolve to the same dead thenable.
    //
    // A Mini App is "backgrounded constantly" on a phone (see
    // `components/reactbits/card-effect-layer.tsx`), and the same file records
    // that a return can arrive with NO visibility event at all — so on that
    // surface the release condition is one the product cannot count on. One
    // lost bootstrap request therefore used to cost the whole session its
    // operator identity, silently, with no way back short of a reload the
    // subscriber has no reason to perform.
    //
    // Failing fast instead makes the poll below the ONE retry policy this query
    // has, and it is a policy that cannot park. The cost is stated plainly: a
    // blip that the old 1s/2s attempts would have papered over now shows the
    // built-in identity until the next tick.
    retry: false,
    refetchOnWindowFocus: false,
    // Keep trying for as long as the cabinet has nothing but its built-in
    // identity to show. With `retry: false` above this is the query's ONLY
    // retry, and that is deliberate — it is the one that cannot be parked by a
    // platform signal. A blip here is ordinary: a carrier hiccup on a launch
    // that has not reached the VPN yet, a 429 out of the shared `/api` budget,
    // an upstream still warming. Self-terminating: `query.state.data` sees only
    // real fetched payloads, because `placeholderData` is never written to
    // the cache, so the polling stops for good on the first one that lands.
    refetchInterval: (query) => publicConfigRefetchInterval(query.state.data, bootPossible),
    // Poll REGARDLESS of what the platform claims about visibility, for as long
    // as the cabinet has never received an operator payload. Without this the
    // line above is decorative on the surface it was written for: React Query
    // only issues the tick when `refetchIntervalInBackground` is set OR
    // `focusManager.isFocused()` — i.e. `document.visibilityState !== "hidden"`
    // — so on a client whose Page Visibility never says "visible", the timer
    // fires and the request does not. `publicConfigRefetchInBackground` reads
    // the same cached payload the cadence above reads, so both switch off
    // together on the first real response and a healthy launch never polls in
    // the background at all.
    refetchIntervalInBackground: publicConfigRefetchInBackground(
      queryClient.getQueryData<PublicConfig>(["public-config"]),
    ),
    // A valid browser snapshot is used only until the request resolves. With
    // no snapshot (or unavailable storage), this preserves the built-in first
    // paint defaults exactly as before.
    placeholderData: selectBrandingProviderConfig(undefined, snapshot),
  });

  // Refetch branding when the tab / Mini App is presented again, so an open
  // session picks up operator theme edits without a manual reload. Throttled
  // so rapid switches don't hammer the endpoint (the server-side cache makes
  // each call cheap regardless).
  //
  // `pageshow` is here for the same reason `card-effect-layer.tsx` had to add
  // it: going back to this app does not always re-run the document, and a
  // thaw out of the frozen/back-forward state arrives with NO
  // `visibilitychange` — the document never became hidden as far as that event
  // is concerned, it stopped existing and started again. A listener bound to
  // `visibilitychange` alone therefore never runs on exactly the return this
  // recovery exists for. Both events share one handler and one throttle;
  // `shouldRefetchOnReturn` carries the difference between them.
  useEffect(() => {
    let lastRefetch = 0;
    const THROTTLE_MS = 15_000;
    const onReturn = (event: Event): void => {
      if (!shouldRefetchOnReturn(event.type, document.visibilityState)) return;
      const now = Date.now();
      if (now - lastRefetch < THROTTLE_MS) return;
      lastRefetch = now;
      void refetch();
    };
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("pageshow", onReturn);
    return () => {
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("pageshow", onReturn);
    };
  }, [refetch]);

  const config = selectBrandingProviderConfig(data, snapshot);
  // The neutral screen, and while it is up the head keeps what the server
  // wrote: the effects below that name the brand (title, icons, home-screen
  // title) would otherwise write the built-in «Reiwa» into it.
  const booting = shouldShowBootScreen(snapshot, data !== undefined && !isPlaceholderData, bootWindowOver);
  const defaultThemeMode: BrandingThemeMode =
    config.branding.themeDefaultMode === "light" ? "light" : "dark";
  const themePreferenceKey = themeModeStorageKey(config.branding);
  const canChooseThemeMode =
    config.branding.themeModePolicy === "user-selectable" &&
    themePreferenceKey !== null &&
    config.branding.themeVariants !== null &&
    config.branding.themeVariants !== undefined;
  const [themePreference, setThemePreference] = useState<ThemeModePreference>(
    () => ({ key: null, mode: null }),
  );

  /**
   * The ACCOUNT's own choice, from the session.
   *
   * This section kept the choice in `localStorage` only, so the same customer
   * on a second device — or in another browser — fell back to the operator's
   * default, while the language they chose followed them everywhere
   * (`users.language`). The panel stores the brightness the same way now
   * (`users.theme_mode`, `PATCH /me/theme-mode`); the per-browser key stays the
   * fast path and the fallback for a panel that predates the column, and it is
   * what the choice is written to first, so the next paint is instant.
   */
  const sessionQuery = useQuery({
    queryKey: SESSION_QUERY_KEY,
    queryFn: fetchSessionOrNull,
    networkMode: "always",
    retryOnMount: false,
    staleTime: SESSION_STALE_TIME_MS,
    retry: false,
    // Nothing to ask for while the operator does not allow a choice at all.
    enabled: canChooseThemeMode,
  });
  const accountThemeMode: BrandingThemeMode | null =
    sessionQuery.data?.themeMode === "light" || sessionQuery.data?.themeMode === "dark"
      ? sessionQuery.data.themeMode
      : null;

  // The selected brightness belongs to the current concept identity. Keeping
  // only this primitive in state avoids duplicating the branding payload; the
  // effective visual is derived below from the admin source of truth.
  useLayoutEffect(() => {
    setThemePreference({
      key: themePreferenceKey,
      mode: canChooseThemeMode
        ? resolveThemeModePreference(
            readStoredThemeMode(themePreferenceKey),
            accountThemeMode,
          )
        : null,
    });
  }, [canChooseThemeMode, themePreferenceKey, accountThemeMode]);

  const themeMode =
    canChooseThemeMode && themePreference.key === themePreferenceKey && themePreference.mode
      ? themePreference.mode
      : defaultThemeMode;
  const effectiveBranding = useMemo(
    () => resolveBrandingThemeMode(config.branding, themeMode),
    [config.branding, themeMode],
  );
  const setThemeMode = useCallback(
    (mode: BrandingThemeMode): void => {
      if (!canChooseThemeMode || !themePreferenceKey) return;
      setThemePreference({ key: themePreferenceKey, mode });
      try {
        window.localStorage.setItem(themePreferenceKey, mode);
      } catch {
        // The visual change remains available for this session even when the
        // browser blocks storage (private/TMA restrictions).
      }
      // And on the account, so the choice follows the person to another device.
      // Best-effort: an older panel has no such route, and the local copy above
      // already made this browser remember it.
      void updateThemeMode(mode).catch(() => undefined);
    },
    [canChooseThemeMode, themePreferenceKey],
  );

  // Apply branding tokens before the browser paints. In particular, a valid
  // last-known-good snapshot must never render one frame with the built-in
  // palette while the admin panel is unavailable.
  useLayoutEffect(() => {
    applyBrandingToDocument(effectiveBranding);
  }, [effectiveBranding]);

  // Persist only data confirmed by React Query as a real (non-placeholder)
  // successful result. A failed refresh leaves the last known-good snapshot
  // untouched for the next cold SPA boot.
  useEffect(() => {
    if (!shouldPersistPublicConfig(data, dataUpdatedAt, isPlaceholderData, isSuccess)) return;
    writePublicConfigSnapshot(data);
  }, [data, dataUpdatedAt, isPlaceholderData, isSuccess]);

  // Report the one bootstrap outcome the cabinet cannot present honestly: the
  // fetch failed AND no stored snapshot exists, so the subscriber is looking
  // at the built-in Reiwa identity — stock palette, stock mark, the name
  // `Reiwa`, and the three-item fallback navigation instead of the operator's.
  // It renders as a perfectly working cabinet, which is precisely why this
  // reached production unreported. The report carries the user agent, so the
  // operator can see WHICH clients cannot reach their own configuration
  // rather than having to reproduce it on a device they may not own.
  const paintingDefaults = shouldReportDefaultsPaint(isError, data, snapshot);
  useEffect(() => {
    if (!paintingDefaults) return;
    // Not on the FIRST failure. The poll above is this query's only retry, and
    // one attempt failing is ordinary — the report then reached the operator as
    // an ERROR for a state that fixed itself on the next tick. The timer is
    // cleared the moment a payload lands (this boolean goes false), so
    // what is reported is a client that could not read the configuration for
    // the whole window, not one that had a bad moment.
    // One report per session by construction: the effect depends on this one
    // boolean, which can never go back to true once a payload has landed, and
    // never changes while the cabinet stays unbranded.
    const timer = window.setTimeout(() => {
      reportClientError({
        message: DEFAULTS_PAINT_MESSAGE,
        kind: "branding.defaults-painted",
      });
    }, DEFAULTS_PAINT_REPORT_AFTER_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [paintingDefaults]);

  // Set the document (browser tab) title from the operator's webTitle,
  // falling back to projectName, then the brand name — the rule the API uses
  // for the `<title>` it serves (`lib/document-title.ts`), so the tab keeps the
  // name it loaded with.
  const webTitle = config.platformBranding?.webTitle;
  const projectName = config.platformBranding?.projectName;
  const brandName = config.branding.brandName;
  useEffect(() => {
    if (booting) return;
    const title = documentTitleOf({ platformBranding: { webTitle, projectName }, branding: { brandName } });
    if (title !== null) {
      document.title = title;
    }
  }, [booting, webTitle, projectName, brandName]);

  // Point the iOS "Add to Home Screen" icon at the operator's PWA icon / logo.
  // iOS reads `<link rel="apple-touch-icon">` from the DOM at install time, so
  // updating it here white-labels the home-screen icon on Safari (the dynamic
  // manifest covers Android/Chrome). Falls back to the static Reiwa icon.
  useEffect(() => {
    if (booting) return;
    const icon =
      config.branding.pwaIconUrl?.trim() ||
      config.branding.logoUrl?.trim() ||
      "/icons/icon-192x192.png";
    let link = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
    if (!link) {
      link = document.createElement("link");
      link.rel = "apple-touch-icon";
      document.head.appendChild(link);
    }
    link.href = icon;
  }, [booting, config.branding.pwaIconUrl, config.branding.logoUrl]);

  // White-label the browser-tab favicon (`<link rel="icon">`, hardcoded to
  // `/Reiwa-logo.svg` in index.html). The apple-touch-icon effect above only
  // covers the iOS home-screen install icon; the desktop/mobile browser tab
  // reads `rel="icon"` separately, so without this the operator's custom icon
  // shows on the installed PWA but NOT in the browser tab. Prefer the explicit
  // PWA icon, then the brand logo; fall back to the static Reiwa SVG.
  useEffect(() => {
    if (booting) return;
    const favicon =
      config.branding.pwaIconUrl?.trim() ||
      config.branding.logoUrl?.trim() ||
      "/Reiwa-logo.svg";
    let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!link) {
      link = document.createElement("link");
      link.rel = "icon";
      document.head.appendChild(link);
    }
    // Drop the hardcoded `type="image/svg+xml"` so a PNG/ICO operator icon
    // isn't mis-typed; let the browser sniff the actual content type.
    link.removeAttribute("type");
    link.href = favicon;
  }, [booting, config.branding.pwaIconUrl, config.branding.logoUrl]);

  // White-label the iOS home-screen app title. Safari bakes the value of
  // `<meta name="apple-mobile-web-app-title">` (hardcoded "Reiwa" in index.html)
  // into the installed icon label, so patch it from the operator brand name.
  useEffect(() => {
    if (booting) return;
    const name = config.branding.brandName?.trim();
    if (!name) return;
    let meta = document.querySelector<HTMLMetaElement>(
      'meta[name="apple-mobile-web-app-title"]',
    );
    if (!meta) {
      meta = document.createElement("meta");
      meta.name = "apple-mobile-web-app-title";
      document.head.appendChild(meta);
    }
    meta.content = name;
  }, [booting, config.branding.brandName]);

  // Keep browser/PWA chrome in sync after a successful live refresh. The
  // synchronous head bootstrap covers cold starts; this effect covers theme
  // changes received while the application is already open.
  useEffect(() => {
    let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement("meta");
      meta.name = "theme-color";
      document.head.appendChild(meta);
    }
    meta.content = effectiveBranding.bgPrimary;
  }, [effectiveBranding.bgPrimary]);

  // Synchronise i18n with the operator-configured default locale, but only
  // when the user has not made an explicit choice yet.
  useEffect(() => {
    let userChosen: string | null = null;
    try {
      userChosen = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    } catch {
      /* storage unavailable */
    }
    if (userChosen) return;
    const candidate = config.defaultLocale;
    if (config.locales.includes(candidate) && i18n.language !== candidate) {
      void i18n.changeLanguage(candidate);
    }
  }, [config.defaultLocale, config.locales, i18n]);

  const value = useMemo<BrandingContextValue>(
    () => ({
      branding: effectiveBranding,
      locales: config.locales,
      defaultLocale: config.defaultLocale,
      defaultCurrency: config.defaultCurrency,
      customIcons: config.customIcons ?? [],
      botUsername: config.botUsername ?? null,
      supportUsername: config.supportUsername ?? null,
      emailEnabled: config.emailEnabled ?? false,
      entry: resolveEntrySettings(config.platformBranding?.entry),
      priceDisplay: resolvePriceDisplay(config.pricingDisplay),
      themeMode,
      canChooseThemeMode,
      setThemeMode,
      // `placeholderData` is always defined (the selector falls back to the
      // snapshot, then to the built-in defaults), so React Query reports
      // `success` on the very first render and `isLoading` is false for the
      // whole life of the app. Consumers that must distinguish "operator
      // config has arrived" from "we are still painting defaults" — the
      // `?link=email` deep link is the live one — need the placeholder flag
      // folded in. Self-terminating: the placeholder branch only applies
      // while the query is `pending`, so a permanent fetch failure flips
      // `status` to `error`, clears `isPlaceholderData`, and releases the
      // waiters instead of hanging on defaults forever.
      isLoading: isLoading || isPlaceholderData,
    }),
    [effectiveBranding, config.locales, config.defaultLocale, config.defaultCurrency, config.customIcons, config.botUsername, config.supportUsername, config.emailEnabled, config.platformBranding?.entry, config.pricingDisplay, themeMode, canChooseThemeMode, setThemeMode, isLoading, isPlaceholderData],
  );

  return (
    <StudioTheme.Provider value={{ primary: effectiveBranding.primary, logo: effectiveBranding.cardLogoUrl || effectiveBranding.logoUrl }}>
    <BrandingContext.Provider value={value}>
      {booting ? <BrandingBootScreen label={t("common.loading")} /> : children}
    </BrandingContext.Provider>
    </StudioTheme.Provider>
  );
}

/**
 * What a visitor with no copy of the operator config sees while it is on its
 * way: no name, no mark, no palette of anyone's — the page background and a
 * quiet spinner. It used to be the built-in «Reiwa» identity, painted as a
 * working cabinet (`BOOT_SCREEN_MAX_MS`).
 */
function BrandingBootScreen({ label }: { readonly label: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      data-branding-boot=""
      className="flex h-dvh w-full items-center justify-center bg-(--brand-bg-primary) text-foreground"
    >
      <span
        aria-hidden="true"
        className="size-6 animate-spin rounded-full border-2 border-current border-t-transparent opacity-40 motion-reduce:animate-none"
      />
      <span className="sr-only">{label}</span>
    </div>
  );
}

export function useBranding(): BrandingContextValue {
  return useContext(BrandingContext);
}
