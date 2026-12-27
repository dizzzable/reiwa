import { createContext } from 'react'

export const StudioTheme = createContext<{ primary?: string; logo?: string | null }>({})

export function studioPalette(primary: string | undefined, original: unknown): string[] {
  const match = primary?.match(/^#([\da-f]{6})(?:[\da-f]{2})?$/i)
  const short = primary?.match(/^#([\da-f]{3})[\da-f]?$/i)
  const hex = match?.[1] ?? short?.[1]?.split('').map(v => v + v).join('')
  if (hex) {
    const mix = (k: number) => '#' + [0, 2, 4].map(i => {
      const n = parseInt(hex.slice(i, i + 2), 16)
      return Math.round(k > 0 ? n + (255 - n) * k : n * (1 + k)).toString(16).padStart(2, '0')
    }).join('')
    return [mix(-0.56), mix(0), mix(0.74)]
  }
  return ['#334477', '#66bbff', '#ddffff'].map((fallback, i) => {
    const v: unknown = Array.isArray(original) ? original[i] : null
    return typeof v === 'string' && /^#[a-f0-9]{6}$/i.test(v) ? v : fallback
  })
}

export function usesStudioMark(id: string) {
  return /^(?:studioGemSmoke|studioMetalLogo|studioNeonLogo|studioParticleLogo|studioLogoPattern|studioEmbossedLogo|studioHeatmap|studioPulsingBorder)$/.test(id)
}

// Approximate the backing under the labels, not the brightest moving glint.
// Mean contributions (%) of the three uniforms and a fixed additive term
// measured with basis colours at four phases. No readPixels in production.
const weights: Record<string, readonly [number, number, number, number]> = {
  studioLiquidGlass: [37, 41, 7, 1],
  studioFlutedGlass: [54, 30, 33, 1],
  studioLiquidMetal: [33, 38, 9, 1],
  studioHolographic: [22, 35, 39, 67],
  studioDiamond: [32, 41, 10, 1],
  studioPearl: [18, 31, 30, 11],
  studioCarbon: [78, 8, 1, 1],
  studioBrushedGold: [34, 32, 10, 1],
  studioWater: [61, 38, 28, 1],
  studioOcean: [19, 21, 15, 1],
  studioRainGlass: [39, 10, 6, 1],
  studioClouds: [40, 10, 27, 1],
  studioLava: [89, 31, 6, 1],
  studioInkFlow: [51, 40, 8, 1],
  studioSandDunes: [18, 42, 1, 3],
  studioGodRays: [23, 31, 10, 1],
  studioNebula: [47, 23, 5, 3],
  studioSupernova: [46, 4, 0, 2],
  studioWormhole: [23, 5, 5, 1],
  studioSolarFlare: [43, 11, 3, 1],
  studioPlanetHorizon: [22, 5, 1, 2],
  studioQuantumField: [23, 5, 4, 1],
  studioSmokeRing: [23, 11, 2, 1],
  studioMeteorShower: [73, 0, 0, 2],
  studioNeuroNoise: [23, 17, 2, 1],
  studioCircuitBoard: [23, 4, 8, 1],
  studioVoronoi: [66, 35, 7, 1],
  studioTopography: [42, 6, 7, 1],
  studioDataStream: [42, 7, 4, 1],
  studioHexShield: [23, 32, 2, 1],
  studioDotOrbit: [23, 0, 0, 1],
  studioColorPanels: [36, 14, 22, 1],
  studioGemSmoke: [71, 5, 7, 1],
  studioMetalLogo: [42, 0, 0, 1],
  studioNeonLogo: [23, 1, 1, 1],
  studioParticleLogo: [23, 1, 1, 1],
  studioLogoPattern: [67, 4, 4, 1],
  studioEmbossedLogo: [72, 14, 0, 3],
  studioHeatmap: [50, 0, 0, 1],
  studioPulsingBorder: [62, 6, 8, 1],
}

export function studioBackdrop(id: string, props: Readonly<Record<string, unknown>>, primary?: string) {
  if (!Object.hasOwn(weights, id)) return undefined
  const w = weights[id]!
  const colors = studioPalette(props.themeColors === true ? primary : undefined, props.colors)
  const gain = typeof props.brightness === 'number' && Number.isFinite(props.brightness)
    ? Math.max(.2, Math.min(1.3, props.brightness)) : 1
  return '#' + [1, 3, 5].map(offset => {
    const channel = colors.reduce((sum, hex, i) =>
      sum + parseInt(hex.slice(offset, offset + 2), 16) * w[i]! / 100, w[3])
    const limit = props.softHighlights === false ? 255 : 96
    return Math.min(limit, Math.round(channel * gain)).toString(16).padStart(2, '0')
  }).join('')
}
