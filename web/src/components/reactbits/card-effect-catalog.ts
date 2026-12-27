/**
 * Every animated card background this bundle ships, described once.
 *
 * Before this file the same list of effect names lived in six hand-kept places
 * across two repositories: the component map, the default props, the fallback
 * palettes, the set needing WebGL2, the set drawing on a plain canvas, and the
 * set whose output escapes its input palette. Adding one effect meant finding
 * all six, and forgetting one stayed invisible until a device without WebGL2
 * showed a grey card, or a contrast check picked unreadable text.
 *
 * Each effect is now stated once here, and every one of those structures is
 * derived. The derivation is the point: a missing entry became impossible
 * rather than merely unlikely.
 *
 * Deliberately free of React and of any renderer import. Contrast analysis and
 * the runtime policy read this file, and they run in plain Node during tests;
 * pulling a component in here would drag `ogl` and `three` behind it into every
 * chunk and every test that only wanted to know an effect's palette. The
 * components live next door in `card-effect-manifest.ts`, and the type system
 * requires that map to cover exactly the ids below — no more, no fewer.
 */

/**
 * What an effect needs from the device in order to paint.
 *
 * `canvas2d` is not a lesser tier but a different one: those effects need no
 * GPU context at all, so they run where a shader cannot start and they do not
 * consume one of the handful of live WebGL contexts a mobile browser allows.
 * Filing a canvas effect as `webgl1` costs it exactly the devices it was chosen
 * for.
 */
export type CardEffectRenderer = "canvas2d" | "webgl1" | "webgl2";

export interface CardEffectEntry {
  readonly renderer: CardEffectRenderer;
  /** Props applied beneath the operator's, so every prop always has a value. */
  readonly defaults: Record<string, unknown>;
  /**
   * Colours for the static stand-in drawn when the real renderer cannot run,
   * and the input side of the card's text-contrast analysis.
   */
  readonly palette: readonly string[];
  /**
   * Set when the shader can emit colours outside the palette it was given —
   * additive blending, glow, procedural noise, post-contrast. Contrast analysis
   * then has to assume both display extremes instead of trusting the operator's
   * uniforms.
   */
  readonly fullOutputGamut?: true;
}

export const DEFAULT_CARD_EFFECT_PALETTE = ["#5227FF", "#7CFF67", "#5227FF"] as const;

function studioEntry(colors: string[]): CardEffectEntry {
  return { renderer: "webgl1", palette: colors, fullOutputGamut: true, defaults: { colors, speed: 1, scale: 1, brightness: 1, reverse: false, interactive: false, themeColors: false, softHighlights: true } };
}

export const CARD_EFFECT_CATALOG = {
  aurora: {
    renderer: "webgl1",
    defaults: { colorStops: ["#5227FF", "#7cff67", "#5227FF"], amplitude: 1.0, blend: 0.5, speed: 1.0 },
    palette: DEFAULT_CARD_EFFECT_PALETTE,
  },
  threads: {
    renderer: "webgl1",
    defaults: { color: [1, 1, 1], amplitude: 1, distance: 0 },
    palette: ["#ffffff"],
  },
  softAurora: {
    renderer: "webgl1",
    defaults: { color1: "#f7f7f7", color2: "#e100ff", speed: 0.6, scale: 1.5, brightness: 1, noiseFrequency: 2.5 },
    palette: ["#f7f7f7", "#e100ff"],
    fullOutputGamut: true,
  },
  rippleGrid: {
    renderer: "webgl1",
    defaults: { gridColor: "#ffffff", rippleIntensity: 0.05, gridSize: 10, glowIntensity: 0.1, enableRainbow: false },
    palette: ["#ffffff"],
    fullOutputGamut: true,
  },
  radar: {
    renderer: "webgl1",
    defaults: { color: "#9f29ff", speed: 1, ringCount: 10, spokeCount: 10, sweepSpeed: 1, brightness: 1 },
    palette: ["#9f29ff", "#000000"],
    fullOutputGamut: true,
  },
  plasma: {
    renderer: "webgl2",
    defaults: { color: "#ffffff", speed: 1, scale: 1 },
    palette: ["#ffffff", "#000000"],
  },
  particles: {
    renderer: "webgl1",
    defaults: { particleColors: ["#ffffff", "#ffffff", "#ffffff"], particleCount: 200, speed: 0.1, particleBaseSize: 100 },
    palette: ["#ffffff"],
    fullOutputGamut: true,
  },
  liquidChrome: {
    renderer: "webgl1",
    defaults: { baseColor: [0.1, 0.1, 0.1], speed: 0.2, amplitude: 0.5, frequencyX: 3, frequencyY: 2 },
    palette: ["#1a1a1a", "#000000", "#ffffff"],
    fullOutputGamut: true,
  },
  lineWaves: {
    renderer: "webgl1",
    defaults: { color1: "#ffffff", color2: "#ffffff", color3: "#ffffff", speed: 0.3, brightness: 0.2, warpIntensity: 1 },
    palette: ["#ffffff"],
    fullOutputGamut: true,
  },
  iridescence: {
    renderer: "webgl1",
    defaults: { color: [1, 1, 1], speed: 1, amplitude: 0.1 },
    palette: ["#ffffff", "#000000"],
  },
  grainient: {
    renderer: "webgl2",
    defaults: { color1: "#FF9FFC", color2: "#5227FF", color3: "#B497CF", timeSpeed: 0.25, grainAmount: 0.1, warpStrength: 1, contrast: 1.5 },
    palette: ["#ff9ffc", "#5227ff", "#b497cf"],
    fullOutputGamut: true,
  },
  galaxy: {
    renderer: "webgl1",
    defaults: { speed: 1, density: 1, hueShift: 140, glowIntensity: 0.3, twinkleIntensity: 0.3 },
    palette: ["#ffffff", "#000000"],
    fullOutputGamut: true,
  },
  balatro: {
    renderer: "webgl1",
    defaults: { color1: "#DE443B", color2: "#006BB4", color3: "#162325", spinSpeed: 7, spinRotation: -2, contrast: 3.5, lighting: 0.4 },
    palette: ["#de443b", "#006bb4", "#162325"],
    fullOutputGamut: true,
  },
  waves: {
    renderer: "canvas2d",
    defaults: { lineColor: "#ffffff", backgroundColor: "#00000000", waveSpeedX: 0.0125, waveAmpX: 32, xGap: 10, yGap: 32 },
    palette: ["#ffffff", "#00000000"],
  },
  silk: {
    // Three/Fiber asks its renderer for a WebGL2 context.
    renderer: "webgl2",
    defaults: { speed: 5, scale: 1, color: "#7b7481", noiseIntensity: 1.5, rotation: 0 },
    palette: ["#7b7481"],
  },
  beams: {
    renderer: "webgl2",
    defaults: { lightColor: "#ffffff", speed: 2, beamWidth: 2, beamNumber: 12, noiseIntensity: 1.75, scale: 0.2 },
    palette: ["#ffffff", "#000000"],
  },
  dither: {
    renderer: "webgl2",
    defaults: { waveColor: [0.5, 0.5, 0.5], waveSpeed: 0.05, waveFrequency: 3, waveAmplitude: 0.3, pixelSize: 2, colorNum: 4 },
    palette: ["#808080", "#000000"],
  },
  paperMesh: {
    renderer: "webgl2",
    defaults: { colors: ["#e0eaff", "#241d9a", "#f75092", "#9f50d3"], distortion: 0.8, swirl: 0.1, speed: 1 },
    palette: ["#e0eaff", "#241d9a", "#f75092", "#9f50d3"],
  },
  paperWarp: {
    renderer: "webgl2",
    defaults: { colors: ["#121212", "#9470ff", "#121212", "#8838ff"], proportion: 0.45, softness: 1, distortion: 0.25, swirl: 0.8, swirlIterations: 10, shapeScale: 0.1, shape: "checks", speed: 1 },
    palette: ["#121212", "#9470ff", "#8838ff"],
  },
  paperGrain: {
    renderer: "webgl2",
    defaults: { colorBack: "#000000", colors: ["#7300ff", "#eba8ff", "#00bfff", "#2a00ff"], softness: 0.5, intensity: 0.5, noise: 0.25, shape: "corners", speed: 1 },
    palette: ["#000000", "#7300ff", "#eba8ff", "#00bfff", "#2a00ff"],
  },
  paperDither: {
    renderer: "webgl2",
    defaults: { colorBack: "#000000", colorFront: "#00b2ff", shape: "sphere", type: "4x4", size: 2, scale: 0.6, speed: 1 },
    palette: ["#000000", "#00b2ff"],
  },
  paperSwirl: {
    renderer: "webgl2",
    defaults: { colorBack: "#000000", colors: ["#ffd1d1", "#ff8a8a", "#660000"], bandCount: 4, twist: 0.1, center: 0.2, proportion: 0.5, softness: 0, noiseFrequency: 0.4, noise: 0.2, speed: 0.32 },
    palette: ["#000000", "#ffd1d1", "#ff8a8a", "#660000"],
  },
  paperMetaballs: {
    renderer: "webgl2",
    defaults: { colorBack: "#000000", colors: ["#6e33cc", "#ff5500", "#ffc105", "#ffc800", "#f585ff"], count: 10, size: 0.83, speed: 1 },
    palette: ["#000000", "#6e33cc", "#ff5500", "#ffc105", "#f585ff"],
  },

  // ── Originkit ─────────────────────────────────────────────────────────
  // `defaults` is empty on purpose. Every one of these components declares
  // its own default for every prop, and the file declaring them is the SAME
  // file the panel previews — byte-frozen across both trees. Restating the
  // values here would create a second copy that can disagree with the
  // component, which is the class of bug this catalog exists to end.
  snowfall: {
    renderer: "canvas2d",
    defaults: {},
    palette: ["#ffffff", "#000000"],
  },
  stardust: {
    renderer: "canvas2d",
    defaults: {},
    palette: ["#ffffff", "#000000"],
  },
  asciiRain: {
    renderer: "canvas2d",
    defaults: {},
    palette: ["#ffffff", "#f7ff00", "#000000"],
  },
  asciiFlame: {
    renderer: "canvas2d",
    defaults: {},
    palette: ["#000000", "#b93608", "#ff8b18", "#ffc247"],
  },
  characterWaves: {
    renderer: "canvas2d",
    defaults: {},
    palette: ["#ffffff", "#000000"],
  },
  blinkingSquares: {
    renderer: "canvas2d",
    defaults: {},
    palette: ["#bb29ff", "#000000"],
  },
  lineRipple: {
    renderer: "canvas2d",
    defaults: {},
    palette: ["#ffffff", "#000000"],
  },
  pulseLines: {
    renderer: "canvas2d",
    defaults: {},
    palette: ["#ffffff", "#222222", "#000000"],
  },
  textWave: {
    renderer: "canvas2d",
    defaults: {},
    palette: ["#ffffff", "#000000"],
  },
  pixelCard: {
    renderer: "canvas2d",
    defaults: {},
    palette: ["#ffffff", "#27272a", "#000000"],
  },
  glitterWrap: {
    renderer: "canvas2d",
    defaults: {},
    palette: ["#ffffff", "#000000"],
    fullOutputGamut: true,
  },
  chromaticWaves: {
    renderer: "webgl2",
    defaults: {},
    palette: ["#ffffff", "#000000"],
  },
  dotMatrix: {
    renderer: "webgl2",
    defaults: {},
    palette: ["#ffffff", "#e07000", "#000000"],
  },
  pixelTetris: {
    renderer: "canvas2d",
    defaults: {},
    palette: ["#f9731a", "#ffffff", "#000000"],
    fullOutputGamut: true,
  },
  risingLines: {
    renderer: "canvas2d",
    defaults: {},
    palette: ["#ffffff", "#c918f8", "#000000"],
    fullOutputGamut: true,
  },
  starBurst: {
    renderer: "canvas2d",
    defaults: {},
    palette: ["#ffffff", "#000000"],
    fullOutputGamut: true,
  },
  particleTunnel: {
    renderer: "canvas2d",
    defaults: {},
    palette: ["#ffffff", "#000000"],
  },
  floatingIcons: {
    renderer: "canvas2d",
    defaults: {},
    palette: ["#dd2e44", "#000000"],
    fullOutputGamut: true,
  },
  snakeGrid: {
    renderer: "canvas2d",
    defaults: {},
    palette: ["#ffffff", "#f9731a", "#000000"],
  },
  gridHole: {
    renderer: "canvas2d",
    defaults: {},
    palette: ["#ffffff", "#000000"],
    fullOutputGamut: true,
  },
  waveArcs: {
    renderer: "canvas2d",
    defaults: {},
    palette: ["#ffffff", "#0a0a0a"],
  },
  reactiveGrid: {
    renderer: "canvas2d",
    defaults: {},
    palette: ["#ffffff", "#000000"],
  },
  reactiveLines: {
    renderer: "canvas2d",
    defaults: {},
    palette: ["#ffffff", "#0a0a0a"],
  },
  prismGrid: {
    renderer: "canvas2d",
    defaults: {},
    palette: ["#ffffff", "#ffc2e3", "#deffea", "#dfc2ff", "#000000"],
  },
  thunderstrike: {
    renderer: "webgl1",
    defaults: {},
    palette: ["#593c0c", "#000000"],
    fullOutputGamut: true,
  },
  blackhole: {
    renderer: "canvas2d",
    defaults: {},
    palette: ["#ffffff", "#000000"],
  },
  cosmicOrb: {
    renderer: "webgl1",
    defaults: {},
    palette: ["#6a3cff", "#3ce0ff", "#a24bff", "#ff5ea8", "#000000"],
    fullOutputGamut: true,
  },
  tornado: {
    renderer: "webgl2",
    defaults: {},
    palette: ["#ffffff", "#f9731a", "#000000"],
    fullOutputGamut: true,
  },
  cube: {
    renderer: "canvas2d",
    defaults: {},
    palette: ["#ffffff", "#000000"],
  },
  wordGlobe: {
    renderer: "canvas2d",
    defaults: {},
    palette: ["#ffffff", "#000000"],
  },
  particleSphere: {
    renderer: "webgl2",
    defaults: {},
    palette: ["#ffffff", "#000000"],
    fullOutputGamut: true,
  },
  // ── Repaired reactbits ─────────────────────────────────────────────────────
  // Twelve components repaired in the panel tree and copied here byte-for-byte
  // by `scripts/sync-card-effects.mjs`. Every number below mirrors the panel's
  // own catalog, which is where an operator's range is decided; the parity test
  // compares the two wherever both checkouts exist.
  colorBends: {
    renderer: "webgl1",
    defaults: {
      colors: ["#5227FF", "#FF9FFC", "#B19EEF"], speed: 0.2, rotation: 90, autoRotate: 0,
      scale: 1, frequency: 1, warpStrength: 1, bandWidth: 6, intensity: 1.5, noise: 0.15,
      iterations: 1, parallax: 0.5, mouseInfluence: 1, transparent: true,
    },
    palette: ["#5227FF", "#FF9FFC", "#B19EEF"],
    fullOutputGamut: true,
  },
  pixelBlast: {
    renderer: "webgl2",
    defaults: {
      color: "#B497CF", variant: "square", pixelSize: 3, speed: 0.5, patternScale: 2,
      patternDensity: 1, pixelSizeJitter: 0, edgeFade: 0.5, noiseAmount: 0, enableRipples: true,
      rippleSpeed: 0.3, rippleThickness: 0.1, rippleIntensityScale: 1, liquid: false,
      liquidStrength: 0.1, liquidRadius: 1, liquidWobbleSpeed: 4.5, transparent: true,
    },
    palette: ["#B497CF"],
    fullOutputGamut: true,
  },
  plasmaWave: {
    renderer: "webgl1",
    defaults: {
      colors: ["#A855F7", "#06B6D4"], speed1: 0.05, speed2: 0.05, dir2: 1, bend1: 1, bend2: 0.5,
      focalLength: 0.8, rotationDeg: 0, xOffset: 0, yOffset: 0,
    },
    palette: ["#A855F7", "#06B6D4"],
    fullOutputGamut: true,
  },
  evilEye: {
    renderer: "webgl1",
    defaults: {
      eyeColor: "#FF6F37", backgroundColor: "#000000", intensity: 1.5, flameSpeed: 1,
      pupilSize: 0.6, irisWidth: 0.25, glowIntensity: 0.35, scale: 0.8, noiseScale: 1,
      pupilFollow: 1,
    },
    palette: ["#FF6F37", "#000000"],
    fullOutputGamut: true,
  },
  lightPillar: {
    renderer: "webgl1",
    defaults: {
      topColor: "#5227FF", bottomColor: "#FF9FFC", intensity: 1, rotationSpeed: 0.3,
      glowAmount: 0.005, pillarWidth: 3, pillarHeight: 0.4, pillarRotation: 0,
      noiseIntensity: 0.5, quality: "high", interactive: false,
    },
    palette: ["#5227FF", "#FF9FFC"],
    fullOutputGamut: true,
  },
  prismaticBurst: {
    renderer: "webgl2",
    defaults: {
      colors: ["#FF3D9A", "#5227FF", "#7CFF67"], intensity: 2, speed: 0.5,
      animationType: "rotate3d", distort: 0, rayCount: 0, hoverDampness: 0,
    },
    palette: ["#FF3D9A", "#5227FF", "#7CFF67"],
    fullOutputGamut: true,
  },
  faultyTerminal: {
    renderer: "webgl1",
    defaults: {
      tint: "#ffffff", brightness: 1, timeScale: 0.3, pause: false, scale: 1, digitSize: 1.5,
      scanlineIntensity: 0.3, glitchAmount: 1, flickerAmount: 1, noiseAmp: 1,
      chromaticAberration: 0, dither: 0, curvature: 0.2, mouseReact: true, mouseStrength: 0.2,
      pageLoadAnimation: true,
    },
    palette: ["#ffffff", "#000000"],
    fullOutputGamut: true,
  },
  letterGlitch: {
    renderer: "canvas2d",
    defaults: {
      glitchColors: ["#2b4539", "#61dca3", "#61b3dc"], glitchSpeed: 50,
      backgroundColor: "#000000", smooth: true, centerVignette: false, outerVignette: false,
      characters: "ABCDEFGHIJKLMNOPQRSTUVWXYZ!@#$&*()-_+=/[]{};:<>.,0123456789",
    },
    palette: ["#2b4539", "#61dca3", "#61b3dc"],
  },
  shapeGrid: {
    renderer: "canvas2d",
    defaults: {
      borderColor: "#999999", hoverFillColor: "#222222", shape: "square", direction: "right",
      speed: 1, squareSize: 40, hoverTrailAmount: 0, vignetteColor: "#120F17",
      vignetteStrength: 1,
    },
    palette: ["#999999", "#222222", "#120F17"],
  },
  magicRings: {
    renderer: "webgl1",
    defaults: {
      color: "#fc42ff", colorTwo: "#42fcff", speed: 1, ringCount: 6, opacity: 1,
      attenuation: 10, lineThickness: 2, baseRadius: 0.35, radiusStep: 0.1, scaleRate: 0.1,
      ringGap: 1.5, rotation: 0, noiseAmount: 0.1, fadeIn: 0.7, fadeOut: 0.5, parallax: 0.05,
      followMouse: false, mouseInfluence: 0.2,
    },
    palette: ["#fc42ff", "#42fcff"],
    fullOutputGamut: true,
  },
  laserFlow: {
    renderer: "webgl1",
    defaults: {
      color: "#FF79C6", flowSpeed: 0.35, decay: 1.1, falloffStart: 1.2, verticalSizing: 2,
      horizontalSizing: 0.5, horizontalBeamOffset: 0.1, verticalBeamOffset: 0,
      fogIntensity: 0.45, fogScale: 0.3, fogFallSpeed: 0.6, wispDensity: 1, wispSpeed: 15,
      wispIntensity: 5, flowStrength: 0.25, mouseTiltStrength: 0.01,
    },
    palette: ["#FF79C6", "#000000"],
    fullOutputGamut: true,
  },
  antigravity: {
    renderer: "webgl1",
    defaults: {
      color: "#FF9FFC", autoAnimate: true, count: 300, particleSize: 2, lerpSpeed: 0.1,
      particleShape: "capsule", ringRadius: 10, magnetRadius: 10, fieldStrength: 10,
      waveAmplitude: 1, waveSpeed: 0.4, rotationSpeed: 0.1, pulseSpeed: 3, particleVariance: 1,
      depthFactor: 1,
    },
    palette: ["#FF9FFC"],
  },
  studioLiquidGlass: studioEntry(["#4552ce","#74eeff","#f2dfff"]),
  studioFlutedGlass: studioEntry(["#4338be","#98aaff","#ffbb83"]),
  studioLiquidMetal: studioEntry(["#364966","#c5ddef","#ffffea"]),
  studioHolographic: studioEntry(["#7053cf","#52e9ef","#ffa0dc"]),
  studioDiamond: studioEntry(["#184d97","#72d6fc","#f1f5ff"]),
  studioPearl: studioEntry(["#6860b3","#e6bbfa","#94fff7"]),
  studioCarbon: studioEntry(["#223d56","#7990ba","#a7ffed"]),
  studioBrushedGold: studioEntry(["#9b5114","#fdbc4a","#fff3ba"]),
  studioWater: studioEntry(["#007db9","#28e5fb","#d3fff8"]),
  studioOcean: studioEntry(["#014b8b","#1da7cb","#ffbf84"]),
  studioRainGlass: studioEntry(["#334477","#8daaff","#ff9863"]),
  studioClouds: studioEntry(["#4651a4","#a1c3fb","#ffe2d7"]),
  studioLava: studioEntry(["#730f26","#ff4916","#ffdb5a"]),
  studioInkFlow: studioEntry(["#3d1bb3","#c34de9","#ffadce"]),
  studioSandDunes: studioEntry(["#a05043","#ffb354","#ffe2ad"]),
  studioGodRays: studioEntry(["#10595e","#6fe9b9","#fef4bb"]),
  studioNebula: studioEntry(["#512192","#d964ad","#85ddff"]),
  studioSupernova: studioEntry(["#902349","#fd7847","#fff7b3"]),
  studioWormhole: studioEntry(["#4331ae","#49ccff","#fc78fb"]),
  studioSolarFlare: studioEntry(["#ac1b24","#ff7013","#ffe364"]),
  studioPlanetHorizon: studioEntry(["#173499","#4595ff","#ffdada"]),
  studioQuantumField: studioEntry(["#122c82","#19e6de","#ff66ed"]),
  studioSmokeRing: studioEntry(["#382888","#8d8fff","#ff76d3"]),
  studioMeteorShower: studioEntry(["#122c80","#829fff","#fff4d9"]),
  studioNeuroNoise: studioEntry(["#3c1781","#7c58ff","#7effff"]),
  studioCircuitBoard: studioEntry(["#005348","#16e4b7","#c4ff99"]),
  studioVoronoi: studioEntry(["#323598","#715aff","#fea0ff"]),
  studioTopography: studioEntry(["#124349","#37d3b2","#f7ff98"]),
  studioDataStream: studioEntry(["#072f89","#05ceff","#b1faff"]),
  studioHexShield: studioEntry(["#183b87","#3aaaff","#71fbd5"]),
  studioDotOrbit: studioEntry(["#391080","#b84bfd","#99ffed"]),
  studioColorPanels: studioEntry(["#4334bb","#ff6f65","#ffbeb0"]),
  studioGemSmoke: studioEntry(["#491984","#ff5dd1","#69eeff"]),
  studioMetalLogo: studioEntry(["#293e67","#d8e7ff","#fff2b7"]),
  studioNeonLogo: studioEntry(["#3722af","#04dcff","#ff63ee"]),
  studioParticleLogo: studioEntry(["#173b88","#3fdafa","#d9efff"]),
  studioLogoPattern: studioEntry(["#3832ab","#9b80ff","#ebaaff"]),
  studioEmbossedLogo: studioEntry(["#683219","#ff965e","#ffeec5"]),
  studioHeatmap: studioEntry(["#1c19a4","#ff2557","#ffe75c"]),
  studioPulsingBorder: studioEntry(["#362475","#43eafa","#ff8fe6"]),
} satisfies Record<string, CardEffectEntry>;

/**
 * Every effect this bundle can draw.
 *
 * `"NONE"` is not among them: that is the operator asking for no animation,
 * which the layer settles before it looks anything up here.
 */
export type CardEffectId = keyof typeof CARD_EFFECT_CATALOG;

const ENTRIES: Readonly<Record<string, CardEffectEntry>> = CARD_EFFECT_CATALOG;

/**
 * Whether this build actually ships `id`.
 *
 * The published config no longer restricts `cardEffect` to a closed list, so a
 * newer rezeis-admin cannot freeze an older cabinet — see `isEffectId` in
 * `src/application/ports/public-config-persistence.port.ts`. The id arriving
 * here is therefore arbitrary text, which makes `Object.hasOwn` load-bearing
 * rather than stylistic: `"toString" in CARD_EFFECT_CATALOG` is `true`, and the
 * lookup after it would hand `Object.prototype.toString` to React as though it
 * were a component.
 */
export function isKnownCardEffect(id: string): id is CardEffectId {
  return Object.hasOwn(ENTRIES, id);
}

function entryFor(id: string): CardEffectEntry | null {
  return isKnownCardEffect(id) ? ENTRIES[id] : null;
}

/** Default props for `id`, or an empty set when this build has no such effect. */
export function cardEffectDefaults(id: string): Record<string, unknown> {
  return entryFor(id)?.defaults ?? {};
}

/** The static palette for `id`, falling back to the default card artwork. */
export function cardEffectPalette(id: string): readonly string[] {
  return entryFor(id)?.palette ?? DEFAULT_CARD_EFFECT_PALETTE;
}

export function cardEffectRenderer(id: string): CardEffectRenderer | null {
  return entryFor(id)?.renderer ?? null;
}

export function hasFullOutputGamut(id: string): boolean {
  return entryFor(id)?.fullOutputGamut === true;
}

/**
 * Whether `id` cannot start without a WebGL2 context.
 *
 * Answered from the entry rather than from a separate list, so an effect added
 * without a renderer does not typecheck — which is precisely the omission that
 * used to be silent.
 */
export function requiresWebGL2(id: string): boolean {
  return cardEffectRenderer(id) === "webgl2";
}

/** Whether `id` needs a GPU context at all. Canvas effects do not. */
export function requiresWebGL(id: string): boolean {
  const renderer = cardEffectRenderer(id);
  // `"NONE"` and any unrecognised id draw nothing, so they need nothing.
  // Claiming otherwise would make the layer wait on a capability probe for a
  // component it is never going to mount.
  return renderer !== null && renderer !== "canvas2d";
}
