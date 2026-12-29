import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { BookOpen, ChartColumn, Clock, Gift, Headphones, Shield, Smartphone, Sparkles, Star, Users, Wallet } from 'lucide-react'
import { Link } from 'react-router'
import { applyEvent, matches, readValue, type StudioApp, type StudioEvent, type StudioState, type Facts, type Surface } from './studio'
import { useStudioAssets, type AssetSource } from './studio-assets'
import './studio.css'

const icons = { book: BookOpen, chart: ChartColumn, clock: Clock, gift: Gift, support: Headphones, shield: Shield, device: Smartphone, sparkles: Sparkles, star: Star, users: Users, wallet: Wallet }
const routes = {
  admin: { subscriptions: '/subscriptions', users: '/users', analytics: '/analytics', support: '/support-tickets', plans: '/plans', transactions: '/payments' },
  cabinet: { subscriptions: '/subscription', devices: '/subscription/devices', plans: '/plans', support: '/support', transactions: '/settings/transactions' },
}
const fonts = { rounded: 'ui-rounded, system-ui, sans-serif', serif: 'ui-serif, Georgia, serif', mono: 'ui-monospace, monospace', system: 'system-ui, sans-serif', inherit: 'inherit' }
function style(theme: StudioApp['theme']): CSSProperties {
  return {
    '--sdk-accent': theme?.accent, '--sdk-stop': theme?.gradient,
    '--sdk-angle': theme?.angle !== undefined ? theme.angle + 'deg' : undefined,
    '--sdk-radius': theme?.radius !== undefined ? theme.radius + 'px' : undefined,
    '--sdk-gap': theme?.spacing !== undefined ? theme.spacing + 'px' : undefined,
    fontFamily: theme?.font && fonts[theme.font],
  } as CSSProperties
}

type Motion = StudioApp['motion']
function animate(node: HTMLElement, motion: Motion) {
  if (!motion || !node.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
  const frames = [...motion.frames, {}].map(frameSnapshot)
  node.getAnimations?.().forEach(a => a.cancel())
  node.animate(frames, { duration: motion.duration, easing: motion.easing ?? 'ease-out' })
}
function frameSnapshot(frame: NonNullable<Motion>['frames'][number]) {
  return {
    transform: 'translate(' + (frame.x ?? 0) + 'px,' + (frame.y ?? 0) + 'px) scale(' + ((frame.scale ?? 100) / 100) + ') rotate(' + (frame.rotate ?? 0) + 'deg)',
    opacity: (frame.opacity ?? 100) / 100,
  }
}

function Animated({ motion, children, sequence, theme, wide }: {
  wide?: boolean;
  motion?: Motion; theme?: StudioApp['theme']; children: ReactNode; sequence: number
}) {
  const ref = useRef<HTMLDivElement>(null)
  const previous = useRef(sequence)
  useEffect(() => {
    const node = ref.current
    if (!node || !motion) return
    if (motion.trigger === 'enter') animate(node, motion)
    if (motion.trigger === 'visible' && typeof IntersectionObserver !== 'undefined') {
      const observer = new IntersectionObserver(records => {
        if (!records.some(r => r.isIntersecting)) return
        observer.disconnect()
        animate(node, motion)
      })
      observer.observe(node)
      return () => observer.disconnect()
    }
  }, [motion])
  useEffect(() => {
    if (ref.current && motion?.trigger === 'change' && sequence !== previous.current) animate(ref.current, motion)
    previous.current = sequence
  }, [sequence, motion])
  return <div ref={ref} className="rzx-node" data-wide={wide} data-surface={theme?.surface} style={style(theme)}
    onClick={motion?.trigger === 'tap' ? e => animate(e.currentTarget, motion) : undefined}>{children}</div>
}

function Modal({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal?.()
    return () => dialog?.close?.()
  }, [])
  return <dialog aria-label={title} ref={ref} onCancel={e => { e.preventDefault(); close() }}
    open={typeof HTMLDialogElement === 'undefined' || !HTMLDialogElement.prototype.showModal || undefined}>
    {children}
  </dialog>
}

type Props = AssetSource & {
  app: StudioApp; side: Surface; locale: 'ru' | 'en'; facts?: Facts; state?: StudioState
  save?: (event: StudioEvent) => Promise<StudioState | undefined>
  children?: ReactNode
}

function Range({ min, max, value, submit, label, disabled }: {
  min: number; max: number; value: number; label: ReactNode; disabled: boolean; submit: (n: number) => void
}) {
  const [draft, setDraft] = useState<number>()
  function commit(n: number) {
    setDraft(undefined)
    if (!disabled && n !== value) submit(n)
  }
  return <label>{label} · <output>{draft ?? value}</output>
    <input type="range" min={min} max={max} value={draft ?? value} disabled={disabled}
      onChange={e => setDraft(Number(e.target.value))}
      onPointerUp={e => commit(Number(e.currentTarget.value))}
      onPointerCancel={() => setDraft(undefined)}
      onKeyUp={e => commit(Number(e.currentTarget.value))}
      onBlur={e => commit(Number(e.currentTarget.value))} />
  </label>
}

export default function StudioView({ app, side, locale, state, facts = {}, save, preview, scope, assetFiles, children }: Props) {
  const [local, setLocal] = useState<StudioState>(() => state ?? { sequence: 0, values: app.initial })
  const [page, setPage] = useState(0)
  const [modal, setModal] = useState<number>()
  const resources = useStudioAssets({ scope, assetFiles, preview }, app, page, modal)
  const backdrop = app.theme?.backgroundAsset && resources.images.get(app.theme.backgroundAsset)
  const customStyle = style(app.theme)
  if (resources.font) customStyle.fontFamily = resources.font + ', system-ui, sans-serif'
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const locked = useRef(false)
  const active = state && state.sequence > local.sequence ? state : local
  const { t } = useTranslation()
  const ru = locale === 'ru'
  const copy = (key: string, ruText: string, enText: string) => t('extensions.studio.' + key, {
    lng: locale, defaultValue: ru ? ruText : enText,
  })
  const { values, sequence } = active
  function go(next: number) {
    if (app.pages[next]?.modal) setModal(next)
    else { setPage(next); setModal(undefined) }
  }
  async function send(event: StudioEvent, next?: number) {
    if (locked.current) return
    locked.current = true
    setBusy(true)
    setError(false)
    try {
      const result = app.persist && !preview ? await save?.(event) : applyEvent(app, active, event, facts)
      if (!result || result.sequence !== sequence + 1) setError(true)
      else {
        setLocal(result)
        if (next !== undefined) go(next)
      }
    } catch { setError(true) }
    finally { locked.current = false; setBusy(false) }
  }
  function screen(index: number) {
    const current = app.pages[index]
    if (!current) return null
    return <Animated key={index} motion={app.motion} sequence={sequence}>
      <div className="rzx-head">
        <h3>{current.title[locale]}</h3>
        {index !== 0 && <button type="button" disabled={busy} onClick={() => current.modal ? setModal(undefined) : go(0)}>
          {current.modal ? (copy('close', 'Закрыть', 'Close')) : (copy('start', 'В начало', 'Start'))}
        </button>}
      </div>
      <div className="rzx-grid" data-columns={current.columns}>
        {current.items.map((node, item) => {
          if (!matches(node.when, values, facts)) return null
          const label = node.label[locale]
          const event = { sequence, page: index, item }
          const submit = (value: number) => { void send({ ...event, value }) }
          const Icon = node.icon && icons[node.icon]
          const imageIcon = node.iconAsset && resources.images.get(node.iconAsset)
          const caption = imageIcon || Icon ? <span className="rzx-caption">
            {imageIcon ? <img className="rzx-icon" alt="" src={imageIcon} decoding="async" /> : Icon && <Icon aria-hidden size={17} />}
            {label}
          </span> : label
          function content() {
            switch (node.type) {
              case 'image': {
                const src = resources.images.get(node.asset)
                return src ? <img src={src} alt={label} className="rzx-image" data-fit={node.fit} decoding="async" />
                  : <span className="rzx-placeholder">{label}</span>
              }
              case 'reset': return <button type="button" disabled={busy} onClick={() => void send(event, 0)}>{caption}</button>
              case 'text': return <p data-style={node.style}>{caption}</p>
              case 'metric': return <p>{caption}<strong>{readValue(node.source, values, facts).toLocaleString(locale)}</strong></p>
              case 'progress': return <label>{caption}<progress max={node.max} value={Math.max(0, readValue(node.source, values, facts))} /></label>
              case 'button': return <button type="button" disabled={busy}
                onClick={() => node.run ? void send(event, node.page) : go(node.page ?? 0)}>{caption}</button>
              case 'range': return <Range disabled={busy} label={caption}
                min={node.min} max={node.max} value={values[node.target]} submit={submit} />
              case 'select': return <label>{caption}
                <select disabled={busy} value={values[node.target]} onChange={e => submit(Number(e.target.value))}>
                  {node.options.map((option, i) => <option key={i} value={i}>{option[locale]}</option>)}
                </select>
              </label>
              case 'link': {
                const path = (routes[side] as Partial<Record<typeof node.to, string>>)[node.to]
                return path && (preview ? <span className="rzx-preview">{label} · {path}</span> : <Link to={path}>{caption}<span aria-hidden>&nbsp;↗</span></Link>)
              }
            }
          }
          return <Animated key={item} wide={node.wide} motion={node.motion} theme={node.theme} sequence={sequence}>{content()}</Animated>
        })}
      </div>
      {error && <p role="alert">{copy('error', 'Изменение не подтверждено. Проверьте данные и повторите.', 'Change not confirmed. Check your data and try again.')}</p>}
    </Animated>
  }
  return <section className="rzx-studio" data-side={side} data-preview={preview} data-surface={app.theme?.surface}
    lang={locale} style={customStyle} aria-busy={busy}>
    {backdrop && <img className="rzx-backdrop" alt="" src={backdrop} decoding="async" />}
    {screen(page)}
    {children}
    {modal !== undefined && app.pages[modal] && <Modal title={app.pages[modal].title[locale]} close={() => setModal(undefined)}>{screen(modal)}</Modal>}
  </section>
}
