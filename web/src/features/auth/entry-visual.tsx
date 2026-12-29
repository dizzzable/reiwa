import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { useReducedMotion } from 'motion/react'
import { useTranslation } from 'react-i18next'

import {
  GLOBE_CATALOG,
  resolveGlobePreferences,
  type GlobePreferences,
} from '@/components/reactbits/originkit/globe-preferences'
import { countryPoint } from '@/features/servers/country-points'
import { EntryBrandTile } from '@/components/ui/entry-brand-tile'
import { stripCapacity } from './entry-place-strip'
import { useBranding } from '@/lib/branding-provider'
import type { EntryPlace, EntryRouteSpeed, EntrySettings } from '@/lib/entry-settings'
import { isEntryMediaUrl } from '@/lib/entry-settings'

/**
 * THE SECOND PANE OF THE DESKTOP ENTRY SCREEN (owner, 05.12.2026): what stands
 * opposite the form when the operator picked «две панели».
 *
 * The planets are the cabinet's OWN toolkit — the same three components the
 * Servers sheet draws, lazy-loaded the same way — so there is no second engine
 * to keep alive, and the operator's planetary preferences (variant parameters,
 * colours) are the ones already configured in «Сервера». The entry screen only
 * decides WHICH variant, and whether the country markers are drawn.
 *
 * Everything here is DECORATION and is `aria-hidden`: it carries nothing the
 * form does not already say, and a turning ball is not content for a screen
 * reader.
 */

const Globe = lazy(() => import('@/components/reactbits/originkit/Globe'))
const GlobeMesh = lazy(() => import('@/components/reactbits/originkit/GlobeMesh'))
const DitherGlobe = lazy(() => import('@/components/reactbits/originkit/DitherGlobe'))

/**
 * Where the markers stand when the operator left them on.
 *
 * NOT the customer's servers: before sign-in there are none, and the cabinet
 * must not invent a list that looks like one. A fixed handful of well-known
 * places reads as «the network is everywhere», which is what a decoration on an
 * entry screen is for. With the switch off the planet is bare.
 */
/**
 * The places named on the planet, spread across the world on purpose: a cluster
 * in Europe printed its names on top of each other, and the routes read as
 * short hops instead of a network.
 */
const DEFAULT_PLACES = ['FI', 'TR', 'ZA', 'BR', 'SG'] as const

/**
 * The place's name in the READER'S language, from the platform's own region
 * data — no dictionary to keep in step with 200-odd countries. A runtime
 * without `Intl.DisplayNames` (or a code it refuses) leaves the label off, which
 * is the same picture as `showRoutes: false` rather than an error.
 */
function regionName(code: string, language: string): string | undefined {
  try {
    // `short` first: «США» instead of «Соединённые Штаты Америки». The long form
    // printed over its neighbours and was clipped by its own sprite texture.
    const short = new Intl.DisplayNames([language], { type: 'region', style: 'short' })
    const label = short.of(code)
    return label ?? undefined
  } catch {
    return undefined
  }
}

function decorativeMarkers(
  preferences: GlobePreferences,
  language: string,
  places: readonly EntryPlace[],
): { lat: number; lng: number; label?: string; detail?: string; flagUrl?: string }[] {
  if (!GLOBE_CATALOG[preferences.variant].supportsMarkers) return []
  // Defensive: a partial branding context (an older mock, a hand-built one)
  // means the shipped set, not a crash.
  const chosen =
    places !== undefined && places.length > 0
      ? places
      : DEFAULT_PLACES.map((code) => ({ code, city: null, pingMs: null }))
  return chosen.map((place) => {
    const code = place.code
    const point = countryPoint(code)
    if (point === null) return null
    // The operator's own city wins over the country's name: «Рига» tells a
    // customer more than «Латвия», and it is what the reference shows.
    const label = place.city ?? regionName(code, language)
    const detail = place.pingMs === null ? undefined : `${place.pingMs} ms`
    // The cabinet's own flag set (`public/flags/`, synced from `flag-icons`) —
    // the same files the server list draws. `BASE_URL` rather than a leading
    // slash: the cabinet can be served from a sub-path.
    const flagUrl = `${import.meta.env.BASE_URL}flags/${code.toLowerCase()}.svg`
    return {
      lat: point[0],
      lng: point[1],
      ...(label === undefined ? {} : { label }),
      ...(detail === undefined ? {} : { detail }),
      flagUrl,
    }
  }).filter(
    (
      marker,
    ): marker is {
      lat: number
      lng: number
      label?: string
      detail?: string
      flagUrl: string
    } => marker !== null,
  )
}

export function EntryVisualPane({ entry }: { readonly entry: EntrySettings }) {
  // NOT MOUNTED BELOW `lg`, not merely hidden. A `hidden` pane still constructs
  // the planet and asks for a WebGL context, which is exactly what a phone must
  // not pay for on the login route — the CSS breakpoint and this check read the
  // same query, so they can never disagree about which side of 1024 we are on.
  const wide = useIsWideEnough()
  if (!wide || entry.format !== 'split' || entry.visual === 'none') return null

  return (
    <div
      className="relative hidden overflow-hidden lg:flex lg:w-1/2 lg:items-center lg:justify-center"
      data-entry-visual={entry.visual}
      aria-hidden="true"
    >
      {entry.visual === 'globe' || entry.visual === 'globe-mesh' || entry.visual === 'dither' ? (
        <PlanetPane entry={entry} variant={entry.visual} />
      ) : entry.visual === 'media' ? (
        <MediaPane url={entry.mediaUrl} scrim={entry.mediaScrim} />
      ) : entry.visual === 'brand' ? (
        <BrandPane />
      ) : (
        <EffectPane />
      )}
    </div>
  )
}

/**
 * The same query the `lg:` utilities read, as a boolean — so the pane is not
 * even MOUNTED on a narrow screen. Server-side (no `window`) it answers `false`,
 * which is right: the first paint below a desktop keeps the classic screen.
 */
function useIsWideEnough(): boolean {
  const [wide, setWide] = useState(
    () => typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(min-width: 1024px)').matches
      : false,
  )

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined
    const query = window.matchMedia('(min-width: 1024px)')
    // No synchronous `setWide(query.matches)` here: the initialiser already
    // answered that question for this render, and calling it again inside the
    // effect would be a cascading render for nothing.
    const sync = (): void => setWide(query.matches)
    query.addEventListener('change', sync)
    return () => query.removeEventListener('change', sync)
  }, [])

  return wide
}

/**
 * The sphere's diameter as a share of its box's height, per planet — measured
 * in a browser at the default parameters: the globe's camera (fov 50° at
 * 2.5 / scale) gives 0.67, the mesh planet 0.53, and the dither planet and the
 * still sphere fill their box.
 */
const PLANET_SPHERE_FRACTION: Readonly<Record<'globe' | 'globe-mesh' | 'dither' | 'still', number>> = {
  globe: 0.67,
  'globe-mesh': 0.55,
  dither: 1,
  still: 1,
}
/** The air kept between the sphere and the strip below it, in px. */
const PLANET_STRIP_CLEARANCE = 8

/** What the planet's box is, in pixels, and how far it is moved to stand level with the sign-in card. */
interface PlanetLayout {
  readonly width: number
  readonly height: number
  readonly offsetY: number
  readonly paneWidth: number
}

/**
 * THE PLANET STANDS LEVEL WITH THE CARD, NOT WITH THE COLUMN (owner, 06.12.2026).
 *
 * The form column centres a STACK — the mark above the card, the providers and
 * the guest links below it — so the card itself sits off the stack's middle by
 * however much the two sides differ, and a planet centred in the pane stood
 * visibly higher than the card. The pane therefore measures the card
 * (`[data-entry-card]`, on both screens) and moves the planet's box by the
 * difference of the two centres, clamped so the box never leaves the pane.
 *
 * The box is a size, not a percentage of what is left: the strip under it is
 * absolutely placed and takes no room from it. `sizePercent` is the operator's
 * «Размер планеты»; 100 is the box this screen always had (`base` of the pane,
 * at most `maxWidth` wide), and no size can make the box wider or taller than
 * the pane — a sphere is smaller than its box, so it cannot stick out either.
 *
 * Before the first measure (and where nothing can be measured — a test DOM) the
 * layout is `null` and the box falls back to the old percentages.
 */
function usePlanetLayout(
  paneRef: RefObject<HTMLDivElement | null>,
  { base, maxWidth, sizePercent, hasStrip, sphereFraction }: {
    readonly base: number
    readonly maxWidth: number
    readonly sizePercent: number
    readonly hasStrip: boolean
    readonly sphereFraction: number
  },
): PlanetLayout | null {
  const [layout, setLayout] = useState<PlanetLayout | null>(null)

  useLayoutEffect(() => {
    const pane = paneRef.current
    if (pane === null) return undefined
    const card = pane.closest('main')?.querySelector<HTMLElement>('[data-entry-card]') ?? null
    const strip = hasStrip ? pane.querySelector<HTMLElement>('[data-entry-place-strip]') : null

    const measure = (): void => {
      const box = pane.getBoundingClientRect()
      if (box.width === 0 || box.height === 0) return
      const scale = sizePercent / 100
      const width = Math.min(box.width, Math.min(box.width * base, maxWidth) * scale)
      let height = Math.min(box.height, box.height * base * scale)
      let offsetY = 0
      if (card !== null) {
        const cardBox = card.getBoundingClientRect()
        offsetY = cardBox.top + cardBox.height / 2 - (box.top + box.height / 2)
      }
      // The strip is on the pane's foot and takes no room — but a sphere that
      // would sit on top of it is made smaller instead, down to 60% of its size.
      if (strip !== null) {
        const stripTop = strip.getBoundingClientRect().top - box.top
        const radiusRoom = stripTop - PLANET_STRIP_CLEARANCE - (box.height / 2 + offsetY)
        const fitting = (2 * radiusRoom) / sphereFraction
        if (fitting < height) height = Math.max(height * 0.6, fitting)
      }
      const room = (box.height - height) / 2
      const next: PlanetLayout = {
        width: Math.round(width),
        height: Math.round(height),
        offsetY: Math.round(Math.max(-room, Math.min(room, offsetY))),
        paneWidth: Math.round(box.width),
      }
      setLayout((previous) =>
        previous !== null &&
        previous.width === next.width &&
        previous.height === next.height &&
        previous.offsetY === next.offsetY &&
        previous.paneWidth === next.paneWidth
          ? previous
          : next,
      )
    }

    measure()
    window.addEventListener('resize', measure)
    if (typeof ResizeObserver !== 'function') {
      return () => window.removeEventListener('resize', measure)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(pane)
    if (card !== null) {
      observer.observe(card)
      if (card.parentElement !== null) observer.observe(card.parentElement)
    }
    if (strip !== null) observer.observe(strip)
    return () => {
      window.removeEventListener('resize', measure)
      observer.disconnect()
    }
  }, [paneRef, base, maxWidth, sizePercent, hasStrip, sphereFraction])

  return layout
}

/** The planet and, under it, the strip of places — both laid out against the whole pane. */
function PlanetPane({
  entry,
  variant,
}: {
  readonly entry: EntrySettings
  readonly variant: 'globe' | 'globe-mesh' | 'dither'
}) {
  const paneRef = useRef<HTMLDivElement>(null)
  const reduceMotion = useReducedMotion() === true
  const showStrip = entry.placeStrip ?? true
  const layout = usePlanetLayout(paneRef, {
    base: reduceMotion ? 0.7 : 0.78,
    maxWidth: reduceMotion ? 560 : 680,
    // Defensive, like `places` below: a hand-built context without the newer
    // fields draws today's screen.
    sizePercent: entry.planetSize ?? 100,
    hasStrip: showStrip && (entry.places?.length ?? 0) > 0,
    sphereFraction: PLANET_SPHERE_FRACTION[reduceMotion ? 'still' : variant],
  })
  return (
    <div ref={paneRef} className="absolute inset-0">
      <div className="absolute inset-0 flex items-center justify-center">
        <PlanetStage
          variant={variant}
          showMarkers={entry.showMarkers}
          showRoutes={entry.showRoutes}
          labelColor={entry.labelColor}
          routeColor={entry.routeColor}
          places={entry.places}
          routeSpeed={entry.routeSpeed}
          layout={layout}
        />
      </div>
      {/* The strip under the planet, as on the reference: the same places,
          with their city and latency, readable without hovering anything. It
          is placed on the pane's foot and takes no room from the planet. */}
      {showStrip && <EntryPlaceStrip places={entry.places} paneWidth={layout?.paneWidth ?? null} />}
    </div>
  )
}

/**
 * The strip under the planet: every chosen place, with its flag, its own name
 * and the operator's latency — the reference's carousel (owner's video,
 * 05.12.2026). Static cards, not a looping marquee: a card that slides away is
 * a card the reader cannot finish. Centred, in at most two rows, with «+N» for
 * the rest.
 */
function EntryPlaceStrip({ places, paneWidth }: { readonly places: readonly EntryPlace[]; readonly paneWidth: number | null }) {
  const { i18n } = useTranslation()
  if (places === undefined || places.length === 0) return null
  const { shown, more } = stripCapacity(places.length, paneWidth)
  return (
    <div
      className="absolute inset-x-0 bottom-0 flex flex-wrap justify-center gap-2 px-6 pb-6 pt-2"
      data-entry-place-strip
    >
      {places.slice(0, shown).map((place) => {
        const name = regionName(place.code, i18n.language) ?? place.code
        const flagUrl = `${import.meta.env.BASE_URL}flags/${place.code.toLowerCase()}.svg`
        return (
          <div
            key={place.code}
            className="flex w-[148px] shrink-0 items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-2 backdrop-blur"
          >
            <img src={flagUrl} alt="" className="h-6 w-8 rounded-[3px] object-cover" />
            <div className="min-w-0 flex-1" title={place.city ? place.city + " · " + name : name}>
              <p className="truncate text-xs font-medium text-[color:var(--brand-foreground)]">
                {place.city ?? name}
              </p>
              <p className="flex items-center gap-1 text-[11px] text-[color:var(--brand-muted-foreground)]">
                {place.city && <span className="min-w-0 truncate">{name}</span>}
                {place.pingMs !== null && <span className="shrink-0 whitespace-nowrap tabular-nums">{place.pingMs} ms</span>}
              </p>
            </div>
          </div>
        )
      })}
      {more > 0 && (
        <div
          className="flex w-[148px] shrink-0 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs font-medium text-[color:var(--brand-muted-foreground)] backdrop-blur"
          data-entry-place-more
        >
          +{more}
        </div>
      )}
    </div>
  )
}

function PlanetStage({
  variant,
  showMarkers,
  showRoutes,
  labelColor,
  routeColor,
  places,
  routeSpeed,
  layout,
}: {
  readonly layout: PlanetLayout | null
  readonly variant: 'globe' | 'globe-mesh' | 'dither'
  readonly showMarkers: boolean
  readonly showRoutes: boolean
  readonly labelColor: string | null
  readonly routeColor: string | null
  readonly places: readonly EntryPlace[]
  readonly routeSpeed: EntryRouteSpeed
}) {
  const { branding, themeMode } = useBranding()
  const { i18n } = useTranslation()
  const reduceMotion = useReducedMotion() === true
  const preferences = useMemo(() => {
    const stored = resolveGlobePreferences(
      (branding as { serversGlobe?: unknown }).serversGlobe,
    )
    // `dither` is the entry section's name for `dither-globe`; a `globe-mesh`
    // choice leaves the stored variant alone only for its own kind.
    const wanted =
      variant === 'dither' ? 'dither-globe' : variant === 'globe-mesh' ? 'globe-mesh' : 'globe'
    return { ...stored, variant: wanted } as GlobePreferences
  }, [branding, variant])

  // REDUCED MOTION GETS NO CANVAS AT ALL: not a paused one, not a static frame
  // of WebGL. A soft lit sphere says the same thing, costs nothing, and cannot
  // start turning when a later browser decides the media query no longer
  // applies. `useReducedMotion` re-reads the query, so the choice follows the
  // system setting live.
  if (reduceMotion) {
    return (
      <div className={PLANET_BOX_FALLBACK_REDUCED} style={planetBoxStyle(layout)}>
        <div
          className="h-full w-full rounded-full border border-primary/25"
          style={{
            background:
              'radial-gradient(circle at 32% 28%, color-mix(in oklab, var(--brand-primary) 26%, transparent), transparent 62%)',
            opacity: themeMode === 'light' ? 0.5 : 0.85,
          }}
        />
      </div>
    )
  }

  // The operator's own places, or the shipped set when the list is empty.
  const markers = showMarkers
    ? decorativeMarkers(preferences, i18n.language, places)
    : []
  const p = preferences.props
  const n = (key: string, fallback: number) => (typeof p[key] === 'number' ? (p[key] as number) : fallback)
  const s = (key: string, fallback: string) => (typeof p[key] === 'string' ? (p[key] as string) : fallback)
  const b = (key: string, fallback: boolean) => (typeof p[key] === 'boolean' ? (p[key] as boolean) : fallback)

  return (
    <div className={PLANET_BOX_FALLBACK} style={planetBoxStyle(layout)}>
      <Suspense fallback={null}>
        {preferences.variant === 'globe' ? (
          <Globe
            speed={n('speed', 2)}
            smoothing={n('smoothing', 8)}
            scale={n('scale', 8)}
            direction={s('direction', 'left') === 'right' ? 'right' : 'left'}
            stopOnHover={false}
            initialLatitude={n('initialLatitude', 23)}
            initialLongitude={n('initialLongitude', -23)}
            dragSpeed={n('dragSpeed', 5)}
            detail={n('detail', 5)}
            fill={s('fill', 'dots') === 'solid' ? 'solid' : 'dots'}
            fillColor={s('fillColor', '#FFFFFF')}
            showOutline={b('showOutline', true)}
            outlineColor={s('outlineColor', '#FFFFFF')}
            outlineWidth={n('outlineWidth', 1)}
            showGrid={b('showGrid', true)}
            graticuleColor={s('graticuleColor', '#D4D4D4')}
            oceanColor={s('oceanColor', '#000000')}
            dots={{
              color: s('dotColor', '#FFFFFF'),
              size: n('dotSize', 5),
              density: n('dotDensity', 8),
              allDots: b('allDots', false),
            }}
            markerConfig={{
              markers,
              color: s('markerColor', '#22c55e'),
              size: n('markerSize', 40),
              // «Страны и маршруты»: the name over each dot and a travelling
              // route between consecutive ones. Both are one switch, because a
              // label without a route (or the reverse) reads as broken.
              labels: showRoutes,
              arcs: showRoutes,
              // The operator's own colours, when they set any; otherwise the
              // marker colour, which is what the section shows by default.
              arcColor: routeColor ?? s('markerColor', '#22c55e'),
              routeSpeed,
              labelColor: labelColor ?? undefined,
            }}
          />
        ) : preferences.variant === 'globe-mesh' ? (
          <GlobeMesh
            dot={s('dot', '#FFFFFF')}
            net={s('net', '#22c55e')}
            density={n('density', 20)}
            spin={n('spin', 20)}
            spinDir={s('spinDir', 'right') === 'left' ? 'left' : 'right'}
            hoverOn={false}
            sizePercent={n('sizePercent', 100)}
          />
        ) : (
          <DitherGlobe
            colorA={s('colorA', '#0B0B12')}
            colorB={s('colorB', '#E8E8F0')}
            accent={s('accent', '#22c55e')}
            pixel={n('pixel', 4)}
            levels={n('levels', 6)}
            land={n('land', 50)}
            globeSize={n('globeSize', 100)}
            glowEnabled={b('glowEnabled', true)}
            glowSize={n('glowSize', 12)}
            speed={n('speed', 6)}
            dragEnabled={false}
          />
        )}
      </Suspense>
    </div>
  )
}

/** The box before it is measured: what this screen always used. */
const PLANET_BOX_FALLBACK = 'relative h-[78%] w-[78%] max-w-[680px]'
const PLANET_BOX_FALLBACK_REDUCED = 'relative h-[70%] w-[70%] max-w-[560px]'

/** Measured: exact pixels, moved level with the card. Unmeasured: the classes above alone. */
function planetBoxStyle(layout: PlanetLayout | null): CSSProperties | undefined {
  if (layout === null) return undefined
  return {
    width: layout.width,
    height: layout.height,
    maxWidth: 'none',
    transform: `translateY(${layout.offsetY}px)`,
  }
}

function MediaPane({ url, scrim }: { readonly url: string | null; readonly scrim: number }) {
  // The resolver already refuses anything but `https:`, a `data:image|video`
  // payload, or an uploaded `/uploads/branding/<file>`; the same predicate is
  // re-checked here because `url` may arrive from a caller that bypassed the
  // resolver (a test, a hand-built context), and a `javascript:` source in an
  // `<img>` is not a stylesheet question.
  if (url === null || !isEntryMediaUrl(url)) return null
  const isVideo = /\.(mp4|webm)(\?|#|$)/i.test(url)

  return (
    <div className="relative h-[82%] w-[82%] max-w-[720px] overflow-hidden rounded-3xl border border-white/10">
      {isVideo ? (
        // Muted, looped, inlined: it is wallpaper. `playsInline` keeps iOS from
        // taking it fullscreen, and there are no controls to grab.
        <video
          className="h-full w-full object-cover"
          src={url}
          autoPlay
          muted
          loop
          playsInline
          preload="metadata"
        />
      ) : (
        <img className="h-full w-full object-cover" src={url} alt="" />
      )}
      <div
        className="absolute inset-0 bg-black"
        style={{ opacity: Math.min(80, Math.max(0, scrim)) / 100 }}
      />
    </div>
  )
}

function BrandPane() {
  const { branding } = useBranding()
  const tagline = branding.tagline?.trim() ?? ''
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-10 px-10">
      {/* The cabinet's own mark, scaled up rather than re-drawn: whatever the
          operator set (a logo, the stock mark, a frame) is what stands here. */}
      <div className="origin-center scale-[2.6]">
        <EntryBrandTile />
      </div>
      {tagline.length > 0 && (
        <p className="max-w-[440px] text-center text-xl font-medium text-[color:var(--brand-foreground)]">
          {tagline}
        </p>
      )}
    </div>
  )
}
function EffectPane() {
  return (
    <div
      className="h-full w-full"
      style={{
        background:
          'radial-gradient(60% 60% at 42% 38%, color-mix(in oklab, var(--brand-primary) 18%, transparent), transparent 70%), radial-gradient(50% 50% at 78% 72%, color-mix(in oklab, var(--brand-primary) 10%, transparent), transparent 72%)',
      }}
    />
  )
}
