export interface EntryBackground {
  readonly kind: 'image' | 'video'
  readonly url: string
}

const SAFE_URL = /^(?:https:\/\/[^\s@/]+\/\S*|\/uploads\/branding\/[A-Za-z0-9][A-Za-z0-9_-]*\.[A-Za-z0-9]+)$/

export function resolveEntryBackground(value: unknown): EntryBackground | null {
  if (typeof value !== 'object' || value === null) return null
  const { kind, url } = value as { kind?: unknown; url?: unknown }
  if ((kind !== 'image' && kind !== 'video') || typeof url !== 'string') return null
  const trimmed = url.trim()
  return trimmed.length <= 2048 && SAFE_URL.test(trimmed) ? { kind, url: trimmed } : null
}
