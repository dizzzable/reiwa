/**
 * «ЭКРАН ВХОДА» — what the operator made the sign-in and sign-up screens out of
 * (owner, 04.12.2026), as the panel sends it inside `platformBranding.entry`.
 *
 * A TOTAL READER, deliberately: `resolveEntrySettings` takes `unknown` and
 * always answers with a complete, in-range object. That is the pattern
 * `resolveGlobePreferences` and the QR-style block already use, and for the same
 * reason: the cabinet's public-config guard is ALL OR NOTHING, so a value it
 * refuses discards the entire branding snapshot — colours, logo and texts with
 * it. A malformed section must therefore read as "the shipped screen", never as
 * a reason to throw the operator's identity away. The panel's DTO is where a bad
 * value is the operator's problem.
 */

export const ENTRY_SHEETS = ["glass", "none"] as const;
export type EntrySheet = (typeof ENTRY_SHEETS)[number];

export const ENTRY_WIDTHS = ["narrow", "medium", "wide"] as const;
export type EntryWidth = (typeof ENTRY_WIDTHS)[number];

export const ENTRY_DENSITIES = ["compact", "regular"] as const;
export type EntryDensity = (typeof ENTRY_DENSITIES)[number];

export interface EntrySettings {
  /** The brand mark above the sheet. */
  readonly showLogo: boolean;
  /** The one-line explanation under the heading. */
  readonly showSubtitle: boolean;
  /** The operator's own heading; `null` keeps the cabinet's translated one. */
  readonly title: string | null;
  /** The operator's own explanation; `null` keeps the cabinet's translated one. */
  readonly subtitle: string | null;
  /**
   * «Создать аккаунт». The SCREEN still hides it when registration is closed —
   * that is a separate, unconfigurable rule (see `sign-in-page.tsx`).
   */
  readonly showCreateAccount: boolean;
  /** The divider and the external providers under the form. */
  readonly showProviders: boolean;
  /** The guest-support capsule at the foot of the sheet. */
  readonly showSupport: boolean;
  /** `glass` paints the sheet; `none` leaves the form on the background. */
  readonly sheet: EntrySheet;
  readonly width: EntryWidth;
  readonly density: EntryDensity;
}

/** What every install that never opened the section keeps: the shipped screen. */
export const DEFAULT_ENTRY_SETTINGS: EntrySettings = {
  showLogo: true,
  showSubtitle: true,
  title: null,
  subtitle: null,
  showCreateAccount: true,
  showProviders: true,
  showSupport: true,
  sheet: "glass",
  width: "medium",
  density: "regular",
};

/** The width each choice means, in the sheet's own max-width utilities. */
export const ENTRY_WIDTH_CLASS: Readonly<Record<EntryWidth, string>> = {
  narrow: "max-w-xs",
  medium: "max-w-sm",
  wide: "max-w-md",
};

/**
 * The vertical rhythm. `compact` takes 4 px off every gap and 8 px off the
 * sheet's padding — enough to lift a short screen's content, small enough that
 * nothing collides.
 */
export const ENTRY_DENSITY_CLASS: Readonly<Record<EntryDensity, { readonly column: string; readonly sheet: string }>> = {
  compact: { column: "gap-5", sheet: "px-5 py-5" },
  regular: { column: "gap-8", sheet: "px-5 py-6" },
};

/** Reads the section, replacing anything unreadable with the shipped value. */
export function resolveEntrySettings(value: unknown): EntrySettings {
  const record = isRecord(value) ? value : {};
  return {
    showLogo: readBoolean(record.showLogo, DEFAULT_ENTRY_SETTINGS.showLogo),
    showSubtitle: readBoolean(record.showSubtitle, DEFAULT_ENTRY_SETTINGS.showSubtitle),
    title: readOptionalText(record.title),
    subtitle: readOptionalText(record.subtitle),
    showCreateAccount: readBoolean(
      record.showCreateAccount,
      DEFAULT_ENTRY_SETTINGS.showCreateAccount,
    ),
    showProviders: readBoolean(record.showProviders, DEFAULT_ENTRY_SETTINGS.showProviders),
    showSupport: readBoolean(record.showSupport, DEFAULT_ENTRY_SETTINGS.showSupport),
    sheet: readOneOf(record.sheet, ENTRY_SHEETS, DEFAULT_ENTRY_SETTINGS.sheet),
    width: readOneOf(record.width, ENTRY_WIDTHS, DEFAULT_ENTRY_SETTINGS.width),
    density: readOneOf(record.density, ENTRY_DENSITIES, DEFAULT_ENTRY_SETTINGS.density),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function readOneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

/** A trimmed, non-empty string, or `null` for "use the cabinet's own text". */
function readOptionalText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}
