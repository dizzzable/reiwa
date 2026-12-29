import './entry-skin.css'
import { useEffect, useState, type CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import type { EntrySettings } from '@/lib/entry-settings'
import { watchEntryLayout } from './entry-refresh'

type Copy = { ru: string; en: string }
interface Presentation {
  format?: EntrySettings['format']
  side?: EntrySettings['side']
  visual?: Exclude<EntrySettings['visual'], 'media'>
  providerShape?: 'soft' | 'pill'
  registerTitle?: Copy
}
export interface AuthLayout {
  layout: 'providers-first' | 'form-first'
  order: string[]
  buttons: 'rows' | 'icons' | 'adaptive'
  accountButton?: 'standard' | 'accent'
  registerMessage?: Copy
  providerShape?: Presentation['providerShape']
  collapse: boolean
  sheet?: EntrySettings['sheet']
  width?: EntrySettings['width']
  density?: EntrySettings['density']
}
const fonts = { rounded: 'ui-rounded,system-ui,sans-serif', system: 'system-ui', serif: 'ui-serif,serif', mono: 'ui-monospace,monospace', inherit: 'inherit' }
interface EntryCard { revision?: number; sha256?: string; presentation?: Presentation; title: Copy; message: Copy; auth: AuthLayout; skin?: {
  bannerAsset?: string; font: keyof typeof fonts; accent: string; gradient: string; radius: number; duration: number; easing: string
} }

function skinStyle(skin: EntryCard['skin']): CSSProperties | undefined {
  if (!skin || !Object.hasOwn(fonts, skin.font) || !/^#[0-9a-f]{6}$/i.test(skin.accent) ||
    !/^#[0-9a-f]{6}$/i.test(skin.gradient) || !Number.isInteger(skin.radius) || skin.radius < 0 || skin.radius > 32 ||
    !Number.isInteger(skin.duration) || skin.duration < 80 || skin.duration > 500 ||
    !['ease', 'linear', 'ease-in-out', 'ease-out'].includes(skin.easing)) return
  return {
    '--entry-accent': skin.accent, '--entry-stop': skin.gradient, '--entry-radius': skin.radius + 'px',
    '--entry-duration': skin.duration + 'ms', '--entry-easing': skin.easing, fontFamily: fonts[skin.font],
  } as CSSProperties
}

function isCopy(value: Copy | undefined) {
  return typeof value?.ru === 'string' && typeof value.en === 'string'
}

function parse(raw: unknown) {
  if (!Array.isArray(raw) || raw.length !== 1) return
  const card = raw[0] as EntryCard | null
  const auth = card?.auth
  const view = card?.presentation
  if (view !== undefined && (!view || typeof view !== 'object' ||
    (view.registerTitle !== undefined && !isCopy(view.registerTitle)) ||
    (view.format !== undefined && !['classic', 'split'].includes(view.format)) ||
    (view.side !== undefined && !['left', 'right'].includes(view.side)) ||
    (view.providerShape !== undefined && !['soft', 'pill'].includes(view.providerShape)) ||
    (view.visual !== undefined && !['none', 'brand', 'effect', 'globe', 'globe-mesh', 'dither'].includes(view.visual)))) return
  if (!auth || !isCopy(card?.title) || !isCopy(card?.message) ||
    !['providers-first', 'form-first'].includes(auth.layout) ||
    !['icons', 'rows', 'adaptive'].includes(auth.buttons) ||
    (auth.registerMessage && !isCopy(auth.registerMessage)) || typeof auth.collapse !== 'boolean' ||
    !Array.isArray(auth.order) || !auth.order.every(id => typeof id === 'string') ||
    (auth.width !== undefined && !['narrow', 'medium', 'wide'].includes(auth.width)) ||
    (auth.sheet !== undefined && !['none', 'glass'].includes(auth.sheet)) ||
    (auth.density !== undefined && !['compact', 'regular'].includes(auth.density))) return
  return view?.providerShape ? { ...card, auth: { ...auth, providerShape: view.providerShape } } : card
}

// A cosmetic request must never delay sign-in, trigger session refresh or
// move a field after interaction. Never send the page query or credentials.
export function useEntryLayout(screen: 'login' | 'register', base: EntrySettings, state?: unknown) {
  // Carry geometry only, never content, media or credentials, between forms.
  const hint = state && typeof state === 'object' ? state : {}
  const width = 'entryWidth' in hint ? hint.entryWidth : undefined
  const format = 'entryFormat' in hint ? hint.entryFormat : undefined
  const side = 'entrySide' in hint ? hint.entrySide : undefined
  const { i18n } = useTranslation()
  const [card, setCard] = useState<EntryCard | null>()
  const [links, setLinks] = useState(false)
  const [expanded, setExpanded] = useState<boolean>()
  useEffect(() => watchEntryLayout(screen, (raw, filled) => {
    if (filled) setExpanded(old => old ?? true)
    if (raw === null) return setCard(old => old ?? null)
    const next = parse(raw) ?? null
    setCard(old => JSON.stringify(old) === JSON.stringify(next) ? old : next)
  }), [screen])
  const locale = i18n.language?.startsWith('ru') ? 'ru' : 'en'
  const auth = card?.auth
  const first = auth?.layout === 'providers-first'
  const fold = !!(first && base.showProviders && links && auth?.collapse)
  const view = card?.presentation
  const entry: EntrySettings = auth ? {
    ...base, format: view?.format ?? base.format, side: view?.side ?? base.side, visual: view?.visual ?? base.visual,
    sheet: auth.sheet ?? base.sheet, density: auth.density ?? base.density, width: auth.width ?? base.width,
  } : card === undefined ? {
    ...base,
    width: width === 'narrow' || width === 'medium' || width === 'wide' ? width : base.width,
    format: format === 'split' || format === 'classic' ? format : base.format,
    side: side === 'left' || side === 'right' ? side : base.side,
  } : base
  const nextFrame = auth?.width || view?.format || view?.side
    ? { entryWidth: entry.width, entryFormat: entry.format, entrySide: entry.side } : undefined
  const skin = skinStyle(card?.skin)
  const decoration = skin && typeof card?.skin?.bannerAsset === 'string' && card.sha256 && card.revision
    ? { slot: screen === 'register' ? 'cabinet.register' as const : 'cabinet.login' as const,
        path: card.skin.bannerAsset, sha256: card.sha256, revision: card.revision } : undefined
  return { nextFrame, auth, skin, decoration, entry, first, fold, setLinks, expanded: expanded ?? false, setExpanded,
    title: (screen === 'register' && view?.registerTitle || card?.title)?.[locale],
    subtitle: (screen === 'register' && auth?.registerMessage ? auth.registerMessage : card?.message)?.[locale] }
}
