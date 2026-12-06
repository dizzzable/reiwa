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

/** `classic` — the centred sheet everywhere; `split` — two panes from `lg` up. */
export const ENTRY_FORMATS = ["classic", "split"] as const;
export type EntryFormat = (typeof ENTRY_FORMATS)[number];

export const ENTRY_SIDES = ["left", "right"] as const;
export type EntrySide = (typeof ENTRY_SIDES)[number];

/** Route animation speed; the shader multiplies its base rate by this. */
/** One place on the entry planet: a country, its city and the operator's ping. */
export interface EntryPlace {
  readonly code: string;
  readonly city: string | null;
  readonly pingMs: number | null;
}

export const ENTRY_ROUTE_SPEEDS = ["slow", "normal", "fast"] as const;
export type EntryRouteSpeed = (typeof ENTRY_ROUTE_SPEEDS)[number];

/**
 * What stands opposite the form in `split`. The three planets are the cabinet's
 * own globe toolkit, the same one the Servers sheet draws.
 */
export const ENTRY_VISUALS = [
  "none",
  "globe",
  "globe-mesh",
  "dither",
  "media",
  "brand",
  "effect",
] as const;
export type EntryVisual = (typeof ENTRY_VISUALS)[number];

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
  /**
   * «Показывать тарифы гостям»: `/tariffs` shows the public catalogue and the
   * entry screens link it. Off — `/tariffs` sends a visitor to sign in.
   */
  readonly showTariffs: boolean;
  /** `glass` paints the sheet; `none` leaves the form on the background. */
  readonly sheet: EntrySheet;
  readonly width: EntryWidth;
  readonly density: EntryDensity;
  /** The desktop format; the phone always gets `classic`. */
  readonly format: EntryFormat;
  readonly side: EntrySide;
  readonly visual: EntryVisual;
  readonly mediaUrl: string | null;
  /** 0–80, in percent. */
  readonly mediaScrim: number;
  readonly showMarkers: boolean;
  /** The planet's size in percent of its default, 60–140. */
  readonly planetSize: number;
  /** The strip of country cards under the planet; off leaves the flags on the planet alone. */
  readonly placeStrip: boolean;
  /** Country names beside the markers and the travelling routes between them. */
  readonly showRoutes: boolean;
  /** `#rrggbb` for the names over the planet; `null` follows the markers. */
  readonly labelColor: string | null;
  /** `#rrggbb` for the routes; `null` follows the markers. */
  readonly routeColor: string | null;
  /** The operator's places; EMPTY means the shipped set. */
  readonly places: readonly EntryPlace[];
  /** Route animation speed. */
  readonly routeSpeed: EntryRouteSpeed;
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
  // Off until the operator opens the catalogue to guests.
  showTariffs: false,
  sheet: "glass",
  width: "medium",
  density: "regular",
  // The classic centred screen until the panel asks for the pair: a second pane
  // must never appear — or start a WebGL canvas — on its own.
  format: "classic",
  side: "left",
  visual: "none",
  mediaUrl: null,
  mediaScrim: 35,
  showMarkers: true,
  planetSize: 100,
  // On: the screen keeps today's look until the operator takes the strip off.
  placeStrip: true,
  showRoutes: false,
  // `null` — follow the marker colour. The operator's own hex is set in the
  // panel and arrives here only in `#rrggbb`.
  labelColor: null,
  routeColor: null,
  // Empty — the shipped set of places; the operator's own list (or one taken
  // from their Remnawave nodes) replaces it.
  places: [],
  routeSpeed: "normal",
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
  const visual = readOneOf(record.visual, ENTRY_VISUALS, DEFAULT_ENTRY_SETTINGS.visual);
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
    showTariffs: readBoolean(record.showTariffs, DEFAULT_ENTRY_SETTINGS.showTariffs),
    sheet: readOneOf(record.sheet, ENTRY_SHEETS, DEFAULT_ENTRY_SETTINGS.sheet),
    width: readOneOf(record.width, ENTRY_WIDTHS, DEFAULT_ENTRY_SETTINGS.width),
    density: readOneOf(record.density, ENTRY_DENSITIES, DEFAULT_ENTRY_SETTINGS.density),
    format: readOneOf(record.format, ENTRY_FORMATS, DEFAULT_ENTRY_SETTINGS.format),
    side: readOneOf(record.side, ENTRY_SIDES, DEFAULT_ENTRY_SETTINGS.side),
    visual,
    // A media pane with no usable source is no pane at all: the URL has to be
    // something the browser can load (`https:` or a `data:` payload), which is
    // also the only thing the panel's DTO lets through.
    mediaUrl:
      visual === "media" && isEntryMediaUrl(record.mediaUrl) ? (record.mediaUrl as string) : null,
    mediaScrim: readIntInRange(record.mediaScrim, 0, 80, DEFAULT_ENTRY_SETTINGS.mediaScrim),
    showMarkers: readBoolean(record.showMarkers, DEFAULT_ENTRY_SETTINGS.showMarkers),
    planetSize: readIntInRange(record.planetSize, 60, 140, DEFAULT_ENTRY_SETTINGS.planetSize),
    placeStrip: readBoolean(record.placeStrip, DEFAULT_ENTRY_SETTINGS.placeStrip),
    showRoutes: readBoolean(record.showRoutes, DEFAULT_ENTRY_SETTINGS.showRoutes),
    labelColor: readHexColor(record.labelColor),
    routeColor: readHexColor(record.routeColor),
    places: readEntryPlaces(record.places),
    routeSpeed: readOneOf(record.routeSpeed, ENTRY_ROUTE_SPEEDS, DEFAULT_ENTRY_SETTINGS.routeSpeed),
  };
}

/** `#rrggbb`, or `null` — anything else would be a colour three.js cannot use. */
function readHexColor(value: unknown): string | null {
  return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value.trim())
    ? value.trim().toLowerCase()
    : null;
}

/**
 * Where the entry visual's media may come from: an absolute https URL, an
 * inline `data:` payload, or a file the panel uploaded itself
 * (`/uploads/branding/<name>.<ext>`). The third is what the panel's «Загрузить
 * файл» returns — the cabinet relays those paths from its OWN origin (video
 * included, with Range support), so a 100 MB clip is served from here.
 */
const MEDIA_URL =
  /^(?:https:\/\/\S+|data:(?:image|video)\/[^\s]+|\/uploads\/branding\/[A-Za-z0-9][A-Za-z0-9_-]*\.(?:png|jpe?g|webp|mp4|webm))$/i;

/**
 * The single gate for a media source, shared by the resolver and the pane that
 * renders it. The pane used to carry its own copy of this rule; every copy is a
 * place where an uploaded `/uploads/branding/<file>` could be resolved by one
 * and refused by the other, leaving an empty pane after a successful upload.
 */
export function isEntryMediaUrl(value: unknown): boolean {
  return typeof value === "string" && MEDIA_URL.test(value.trim());
}

function readIntInRange(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max
    ? value
    : fallback;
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

/**
 * The operator's places: ISO alpha-2, upper-cased, de-duplicated, at most 12.
 * Anything else is dropped rather than repaired — a three-letter code is not a
 * country the planet can place.
 */
function readEntryPlaces(value: unknown): EntryPlace[] {
  if (!Array.isArray(value)) return [];
  const places: EntryPlace[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const record = entry as Record<string, unknown>;
    const code = typeof record.code === 'string' ? record.code.trim().toUpperCase() : '';
    if (!/^[A-Z]{2}$/.test(code) || seen.has(code)) continue;
    seen.add(code);
    const city = typeof record.city === 'string' && record.city.trim() !== '' ? record.city.trim().slice(0, 40) : null;
    const ping = record.pingMs;
    places.push({
      code,
      city,
      pingMs: typeof ping === 'number' && Number.isFinite(ping) && ping >= 0 && ping <= 9999 ? Math.round(ping) : null,
    });
    if (places.length >= 12) break;
  }
  return places;
}
