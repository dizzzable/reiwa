export interface ActivityHub {
  readonly mode: 'separate' | 'auto' | 'grouped';
  readonly layout: 'cards' | 'list';
  readonly icon: 'gift' | 'sparkles' | 'game' | 'trophy' | 'star' | 'ticket';
  readonly titleRu: string;
  readonly titleEn: string;
  /** Zero-based insertion points in the mixed list. Native actions stay compatible with older cabinets. */
  readonly plugins: readonly { readonly id: string; readonly position: number; readonly game?: true }[];
}

export function isActivityHub(value: unknown): value is ActivityHub {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const obj = value as Record<string, unknown>;
  const title = (x: unknown) => typeof x === 'string' && x.length <= 32 &&
    !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(x);
  const plugins = obj['plugins'];
  if (Object.keys(obj).length !== 6 || !title(obj['titleRu']) || !title(obj['titleEn']) ||
      !['separate','auto','grouped'].some(mode => obj['mode'] === mode) ||
      !['cards','list'].some(layout => obj['layout'] === layout) ||
      !['gift','sparkles','game','trophy','star','ticket'].some(icon => obj['icon'] === icon) ||
      !Array.isArray(plugins) || plugins.length > 8) return false;
  let previous = -1;
  const ids = new Set<string>();
  for (const entry of plugins as unknown[]) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry) ||
        Object.keys(entry).some(k => !['id','position','game'].includes(k)) ||
        ('game' in entry && entry.game !== true)) return false;
    const { id, position } = entry as Record<string, unknown>;
    if (typeof id !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id) ||
        ids.has(id) || typeof position !== 'number' || !Number.isInteger(position) ||
        position <= previous || position > 4 + ids.size) return false;
    ids.add(id);
    previous = position;
  }
  return true;
}
