// These renderers place sparse glyphs or paths on a steady backing. A
// moving white line is not the surface behind most of the subscription text.
const artwork = {
  asciiFlame: 'pre',
  lineRipple: 'svg',
  pulseLines: 'svg',
  floatingIcons: 'span',
  textWave: 'div > div > div',
  prismGrid: 'div > div > div',
} as const;

export function domArtwork(effect: string): string | undefined {
  return Object.prototype.hasOwnProperty.call(artwork, effect)
    ? artwork[effect as keyof typeof artwork]
    : undefined;
}

// Undefined keeps the shader's normal contrast policy. An empty string
// denotes a transparent layer through which the operator's gradient shows.
export function domBackdrop(effect: string, props: Readonly<Record<string, unknown>>) {
  if (!domArtwork(effect)) return undefined;
  const color = props['backgroundColor'];
  if (typeof color !== 'string') return effect === 'floatingIcons' ? '' : '#000000';
  return color.trim().toLowerCase() === 'transparent' ? '' : color;
}
