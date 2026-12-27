/**
 * Effect id → the React component that draws it.
 *
 * Split out from `card-effect-catalog.ts` on purpose. The catalog is read by
 * contrast analysis and by the runtime policy, both of which run in plain Node
 * during tests and neither of which wants `ogl` or `three` loaded to answer a
 * question about a palette. This file is the half that does reach for the
 * renderers, and only the layer imports it.
 *
 * The map is typed `Record<CardEffectId, …>`, so an effect added to the catalog
 * without a component here — or a component here without a catalog entry — is a
 * compile error rather than a card that silently draws nothing.
 */

import { lazy, type ComponentType, type LazyExoticComponent } from "react";

import { Aurora } from "@/components/ui/aurora";

import type { CardEffectId } from "./card-effect-catalog";

export type CardEffectComponent =
  | LazyExoticComponent<ComponentType<Record<string, unknown>>>
  | ComponentType<Record<string, unknown>>;

/**
 * Each effect is `React.lazy`-loaded so its GPU/canvas code only downloads when
 * an operator has actually selected it. Aurora is the exception: it is the
 * default card effect, so splitting it would put a round trip in front of the
 * most common card in the product.
 */
export const CARD_EFFECT_COMPONENTS: Record<CardEffectId, CardEffectComponent> = {
  studioLiquidGlass: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioLiquidGlass") }))),
  studioFlutedGlass: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioFlutedGlass") }))),
  studioLiquidMetal: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioLiquidMetal") }))),
  studioHolographic: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioHolographic") }))),
  studioDiamond: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioDiamond") }))),
  studioPearl: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioPearl") }))),
  studioCarbon: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioCarbon") }))),
  studioBrushedGold: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioBrushedGold") }))),
  studioWater: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioWater") }))),
  studioOcean: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioOcean") }))),
  studioRainGlass: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioRainGlass") }))),
  studioClouds: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioClouds") }))),
  studioLava: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioLava") }))),
  studioInkFlow: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioInkFlow") }))),
  studioSandDunes: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioSandDunes") }))),
  studioGodRays: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioGodRays") }))),
  studioNebula: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioNebula") }))),
  studioSupernova: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioSupernova") }))),
  studioWormhole: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioWormhole") }))),
  studioSolarFlare: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioSolarFlare") }))),
  studioPlanetHorizon: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioPlanetHorizon") }))),
  studioQuantumField: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioQuantumField") }))),
  studioSmokeRing: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioSmokeRing") }))),
  studioMeteorShower: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioMeteorShower") }))),
  studioNeuroNoise: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioNeuroNoise") }))),
  studioCircuitBoard: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioCircuitBoard") }))),
  studioVoronoi: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioVoronoi") }))),
  studioTopography: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioTopography") }))),
  studioDataStream: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioDataStream") }))),
  studioHexShield: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioHexShield") }))),
  studioDotOrbit: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioDotOrbit") }))),
  studioColorPanels: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioColorPanels") }))),
  studioGemSmoke: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioGemSmoke") }))),
  studioMetalLogo: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioMetalLogo") }))),
  studioNeonLogo: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioNeonLogo") }))),
  studioParticleLogo: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioParticleLogo") }))),
  studioLogoPattern: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioLogoPattern") }))),
  studioEmbossedLogo: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioEmbossedLogo") }))),
  studioHeatmap: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioHeatmap") }))),
  studioPulsingBorder: lazy(() => import("./StudioShader").then(m => ({ default: m.shaderFor("studioPulsingBorder") }))),
  aurora: Aurora as unknown as ComponentType<Record<string, unknown>>,
  threads: lazy(() => import("./Threads")),
  softAurora: lazy(() => import("./SoftAurora")),
  rippleGrid: lazy(() => import("./RippleGrid")),
  radar: lazy(() => import("./Radar")),
  plasma: lazy(() => import("./Plasma")),
  particles: lazy(() => import("./Particles")),
  liquidChrome: lazy(() => import("./LiquidChrome")),
  lineWaves: lazy(() => import("./LineWaves")),
  iridescence: lazy(() => import("./Iridescence")),
  grainient: lazy(() => import("./Grainient")),
  galaxy: lazy(() => import("./Galaxy")),
  balatro: lazy(() => import("./Balatro")),
  waves: lazy(() => import("./Waves")),
  silk: lazy(() => import("./Silk")),
  beams: lazy(() => import("./Beams")),
  dither: lazy(() => import("./Dither")),
  paperMesh: lazy(() => import("./paper").then((m) => ({ default: m.PaperMesh }))),
  paperWarp: lazy(() => import("./paper").then((m) => ({ default: m.PaperWarp }))),
  paperGrain: lazy(() => import("./paper").then((m) => ({ default: m.PaperGrain }))),
  paperDither: lazy(() => import("./paper").then((m) => ({ default: m.PaperDither }))),
  paperSwirl: lazy(() => import("./paper").then((m) => ({ default: m.PaperSwirl }))),
  paperMetaballs: lazy(() => import("./paper").then((m) => ({ default: m.PaperMetaballs }))),
  // Originkit — see the catalog.
  snowfall: lazy(() => import("./originkit/Snowfall")),
  stardust: lazy(() => import("./originkit/Stardust")),
  asciiRain: lazy(() => import("./originkit/AsciiRain")),
  asciiFlame: lazy(() => import("./originkit/AsciiFlame")),
  characterWaves: lazy(() => import("./originkit/CharacterWaves")),
  blinkingSquares: lazy(() => import("./originkit/BlinkingSquares")),
  lineRipple: lazy(() => import("./originkit/LineRippleBackground")),
  pulseLines: lazy(() => import("./originkit/PulseLines")),
  textWave: lazy(() => import("./originkit/TextWave")),
  pixelCard: lazy(() => import("./originkit/PixelCard")),
  glitterWrap: lazy(() => import("./originkit/GlitterWrap")),
  chromaticWaves: lazy(() => import("./originkit/ChromaticWaves")),
  dotMatrix: lazy(() => import("./originkit/DotMatrix")),
  pixelTetris: lazy(() => import("./originkit/PixelTetris")),
  risingLines: lazy(() => import("./originkit/RisingLines")),
  starBurst: lazy(() => import("./originkit/StarBurst")),
  particleTunnel: lazy(() => import("./originkit/ParticleTunnel")),
  floatingIcons: lazy(() => import("./originkit/FloatingIcons")),
  snakeGrid: lazy(() => import("./originkit/SnakeGrid")),
  gridHole: lazy(() => import("./originkit/GridHole")),
  waveArcs: lazy(() => import("./originkit/WaveArcs")),
  reactiveGrid: lazy(() => import("./originkit/ReactiveGrid")),
  reactiveLines: lazy(() => import("./originkit/ReactiveLines")),
  prismGrid: lazy(() => import("./originkit/PrismGrid")),
  thunderstrike: lazy(() => import("./originkit/Thunderstrike")),
  blackhole: lazy(() => import("./originkit/Blackhole")),
  cosmicOrb: lazy(() => import("./originkit/CosmicOrb")),
  tornado: lazy(() => import("./originkit/Tornado")),
  cube: lazy(() => import("./originkit/Cube")),
  wordGlobe: lazy(() => import("./originkit/WordGlobe")),
  particleSphere: lazy(() => import("./originkit/Particlesphere")),

  // Repaired reactbits — see the catalog.
  colorBends: lazy(() => import("./ColorBends")),
  pixelBlast: lazy(() => import("./PixelBlast")),
  plasmaWave: lazy(() => import("./PlasmaWave")),
  evilEye: lazy(() => import("./EvilEye")),
  lightPillar: lazy(() => import("./LightPillar")),
  prismaticBurst: lazy(() => import("./PrismaticBurst")),
  faultyTerminal: lazy(() => import("./FaultyTerminal")),
  letterGlitch: lazy(() => import("./LetterGlitch")),
  shapeGrid: lazy(() => import("./ShapeGrid")),
  magicRings: lazy(() => import("./MagicRings")),
  laserFlow: lazy(() => import("./LaserFlow")),
  antigravity: lazy(() => import("./Antigravity")),
};

export {
  cardEffectDefaults,
  isKnownCardEffect,
  type CardEffectId,
} from "./card-effect-catalog";
