// Wire v1. Independent Docker builds keep identical copies (checked by the parity test).
export const creationEffects = [
  'classic',
  'matrix',
  'particles',
  'glass',
  'neon',
  'blueprint',
  'liquid',
  'hologram',
  'pixel',
  'energy',
  'origami',
  'portal',
  'scanner',
  'quantum',
  'minimal',
  'iris',
  'blinds',
  'constellation',
  'ripple',
  'zip',
] as const;
export const removalEffects = [
  'classic',
  'dust',
  'blackHole',
  'shatter',
  'burn',
  'glitch',
  'paper',
  'shredder',
  'liquid',
  'vapor',
  'pixelCollapse',
  'fold',
  'vortex',
  'freeze',
  'minimal',
  'eclipse',
  'split',
  'domino',
  'crt',
  'wind',
] as const;
export type MotionKind = 'create' | 'remove';
export type EffectId = (typeof creationEffects)[number] | (typeof removalEffects)[number] | 'none';
export type Display = 'any' | 'mobile' | 'desktop';
export type Origin = 'any' | 'trial' | 'purchase' | 'additional';
export interface MotionTrack {
  effects: EffectId[];
  durationMs: number; // 0 uses the effect's own clock
  intensity: number;
  particles: number;
  glow: number;
  color: string;
}
export interface MotionRule {
  kind: MotionKind;
  device: Display;
  origin: Origin;
  planId: string;
  track: MotionTrack;
}
export interface MotionStudio {
  version: 1;
  create: MotionTrack;
  remove: MotionTrack;
  rules: MotionRule[];
  quality: 'auto' | 'eco' | 'high';
  reduced: boolean;
  haptics: boolean;
}
export function defaultTrack(): MotionTrack {
  return { effects: ['classic'], durationMs: 0, intensity: 75, particles: 320, glow: 60, color: 'theme' };
}
export function defaultStudio(): MotionStudio {
  return {
    version: 1,
    create: defaultTrack(),
    remove: defaultTrack(),
    quality: 'auto',
    reduced: false,
    haptics: false,
    rules: [],
  };
}
export const MAX_RULES = 50;
const record = (v: unknown, fields: string[]): v is Record<string, unknown> =>
  !!v &&
  typeof v === 'object' &&
  !Array.isArray(v) &&
  Object.keys(v).length === fields.length &&
  fields.every((key) => Object.prototype.hasOwnProperty.call(v, key));
const integer = (v: unknown, low: number, high: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= low && v <= high;
function validTrack(v: unknown, kind: MotionKind): boolean {
  if (!record(v, ['effects', 'durationMs', 'intensity', 'particles', 'glow', 'color'])) return false;
  const pool = v['effects'];
  const ids: readonly string[] = kind === 'create' ? creationEffects : removalEffects;
  return (
    Array.isArray(pool) &&
    pool.length >= 1 &&
    pool.length <= ids.length &&
    new Set(pool).size === pool.length &&
    pool.every(
      (id) => typeof id === 'string' && (ids.includes(id) || (pool.length === 1 && id === 'none')),
    ) &&
    (v['durationMs'] === 0 || integer(v['durationMs'], 400, 6000)) &&
    integer(v['intensity'], 0, 100) &&
    integer(v['glow'], 0, 100) &&
    integer(v['particles'], 40, 720) &&
    typeof v['color'] === 'string' &&
    (v['color'] === 'theme' || /^#[0-9a-f]{6}$/i.test(v['color']))
  );
}
export function isMotionStudio(v: unknown): v is MotionStudio {
  if (!record(v, ['version', 'create', 'remove', 'rules', 'quality', 'reduced', 'haptics'])) return false;
  if (
    v['version'] !== 1 ||
    typeof v['reduced'] !== 'boolean' ||
    typeof v['haptics'] !== 'boolean' ||
    (v['quality'] !== 'auto' && v['quality'] !== 'eco' && v['quality'] !== 'high') ||
    !validTrack(v['create'], 'create') ||
    !validTrack(v['remove'], 'remove') ||
    !Array.isArray(v['rules']) ||
    v['rules'].length > MAX_RULES
  )
    return false;
  return v['rules'].every(
    (r: unknown) =>
      record(r, ['kind', 'device', 'origin', 'planId', 'track']) &&
      (r['kind'] === 'create' || r['kind'] === 'remove') &&
      (r['device'] === 'any' || r['device'] === 'mobile' || r['device'] === 'desktop') &&
      (r['origin'] === 'any' ||
        r['origin'] === 'trial' ||
        r['origin'] === 'purchase' ||
        (r['kind'] === 'create' && r['origin'] === 'additional')) &&
      typeof r['planId'] === 'string' &&
      /^[a-zA-Z0-9_-]{0,80}$/.test(r['planId']) &&
      validTrack(r['track'], r['kind']),
  );
}

/** Optional and separate from Studio v1 so older clients retain their original effects. */
export const interfaceParts = ['buttons', 'routes', 'dialogs', 'navigation', 'numbers', 'confirmation'] as const;
export type InterfacePart = (typeof interfaceParts)[number];
export type InterfaceMotion = Record<InterfacePart, 'theme' | 'soft' | 'expressive' | 'off'>;
export function defaultInterfaceMotion(): InterfaceMotion {
  return { buttons: 'theme', routes: 'theme', dialogs: 'theme', navigation: 'theme', numbers: 'theme', confirmation: 'theme' };
}
export function isInterfaceMotion(v: unknown): v is InterfaceMotion {
  if (!record(v, [...interfaceParts])) return false;
  return interfaceParts.every(key => v[key] === 'theme' || v[key] === 'soft' || v[key] === 'expressive' || v[key] === 'off');
}
