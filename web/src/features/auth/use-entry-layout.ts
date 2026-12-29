import './entry-skin.css'
import { useEffect, useState, type CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import type { EntrySettings } from '@/lib/entry-settings'

type Copy = { ru: string; en: string }
export interface AuthLayout {
  layout: 'providers-first' | 'form-first'
  order: string[]
  buttons: 'rows' | 'icons' | 'adaptive'
  accountButton?: 'standard' | 'accent'
  registerMessage?: Copy
  collapse: boolean
  sheet?: EntrySettings['sheet']
  width?: EntrySettings['width']
  density?: EntrySettings['density']
}
const fonts = { rounded: 'ui-rounded,system-ui,sans-serif', system: 'system-ui', serif: 'ui-serif,serif', mono: 'ui-monospace,monospace', inherit: 'inherit' }
interface EntryCard { title: Copy; message: Copy; auth: AuthLayout; skin?: {
  font: keyof typeof fonts; accent: string; gradient: string; radius: number; duration: number; easing: string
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
  if (!auth || !isCopy(card?.title) || !isCopy(card?.message) ||
    !['providers-first', 'form-first'].includes(auth.layout) ||
    !['icons', 'rows', 'adaptive'].includes(auth.buttons) ||
    (auth.registerMessage && !isCopy(auth.registerMessage)) || typeof auth.collapse !== 'boolean' ||
    !Array.isArray(auth.order) || !auth.order.every(id => typeof id === 'string') ||
    (auth.width !== undefined && !['narrow', 'medium', 'wide'].includes(auth.width)) ||
    (auth.sheet !== undefined && !['none', 'glass'].includes(auth.sheet)) ||
    (auth.density !== undefined && !['compact', 'regular'].includes(auth.density))) return
  return card
}

// A cosmetic request must never delay sign-in, trigger session refresh or
// move a field after interaction. Never send the page query or credentials.
export function useEntryLayout(screen: 'login' | 'register', base: EntrySettings, state?: unknown) {
  // A hint from the previous form avoids painting the operator's base width
  // between routes. No plugin data or credentials are carried into the next form.
  const hint = state && typeof state === 'object' && 'entryWidth' in state ? state.entryWidth : null
  const pendingWidth = hint === 'narrow' || hint === 'medium' || hint === 'wide' ? hint : null
  const { i18n } = useTranslation()
  const [card, setCard] = useState<EntryCard | null>()
  const [links, setLinks] = useState(false)
  const [expanded, setExpanded] = useState<boolean>()
  useEffect(() => {
    const controller = new AbortController()
    const interacted = () => {
      controller.abort()
      setExpanded(old => old ?? true)
    }
    const timer = setTimeout(() => {
      if (controller.signal.aborted) return
      controller.abort()
      setCard(null)
    }, 1500)
    const stop = () => {
      window.removeEventListener('keydown', interacted, true)
      window.removeEventListener('pointerdown', interacted, true)
    }
    window.addEventListener('keydown', interacted, true)
    window.addEventListener('pointerdown', interacted, true)
    void fetch('/api/v1/extension-entry/cabinet.' + screen, {
      signal: controller.signal, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
    }).then(response => response.ok ? response.json() : null).then(raw => {
      if (!controller.signal.aborted) setCard(parse(raw) ?? null)
    }).catch(() => { if (!controller.signal.aborted) setCard(null) }).finally(() => { clearTimeout(timer); stop() })
    return () => { controller.abort(); clearTimeout(timer); stop() }
  }, [screen])
  const locale = i18n.language?.startsWith('ru') ? 'ru' : 'en'
  const auth = card?.auth
  const first = auth?.layout === 'providers-first'
  const fold = !!(first && base.showProviders && links && auth?.collapse)
  const entry: EntrySettings = auth ? {
    ...base, sheet: auth.sheet ?? base.sheet, density: auth.density ?? base.density, width: auth.width ?? base.width,
  } : card === undefined && pendingWidth ? { ...base, width: pendingWidth } : base
  const nextFrame = auth?.width ? { entryWidth: auth.width } : undefined
  return { nextFrame, auth, skin: skinStyle(card?.skin), entry, first, fold, setLinks, expanded: expanded ?? false, setExpanded,
    title: card?.title[locale], subtitle: (screen === 'register' && auth?.registerMessage ? auth.registerMessage : card?.message)?.[locale] }
}
