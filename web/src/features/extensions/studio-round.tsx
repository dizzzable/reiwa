import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { useReducedMotion } from 'motion/react'
import { useQueryClient } from '@tanstack/react-query'
import { Keyboard, Timer } from 'lucide-react'
import type { Scene37, Sprite37, Sample37 } from '@/lib/api-client/studio37'
import { appendShot, clamp, discardDraft, draftKey, normalized, readDraft, saveDraft, type Round } from './round37'
import { createPainter, type Point, type Sight } from './scene37'

type Props = {
  scene: Scene37; round: Round; sprites: Sprite37[]; gameId: string; revision: number
  ru: boolean; pending: boolean; finish: (roundId: string, samples: Sample37[]) => void
}

const arrows: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
}

function place(event: PointerEvent<HTMLCanvasElement>) {
  return normalized(event.currentTarget.getBoundingClientRect(), event.clientX, event.clientY)
}

function hints(scene: Scene37, ru: boolean) {
  switch (scene.gesture) {
    case 'tap': return ru ? 'Нажимайте на цели.' : 'Tap the targets.'
    case 'hold': {
      const duration = (scene.holdMs / 1000).toLocaleString(ru ? 'ru' : 'en')
      return ru ? 'Удерживайте цель ' + duration + ' с и отпустите.' : 'Hold a target for ' + duration + ' s and release.'
    }
    case 'swipe': return ru ? 'Проведите по цели и отпустите.' : 'Swipe across a target and release.'
    case 'launch': return ru
      ? 'Потяните в сторону цели и отпустите. Чем длиннее линия, тем сильнее бросок.'
      : 'Drag toward a target and release. A longer drag launches faster.'
  }
}

export function StudioRound({ scene, round, sprites, gameId, revision, ru, pending, finish }: Props) {
  const client = useQueryClient()
  const canvas = useRef<HTMLCanvasElement>(null)
  const reduced = useReducedMotion()
  const help = useId()
  const key = draftKey(gameId, revision, round)
  const [results, setResults] = useState(() => readDraft(scene, round, key))
  const input = useRef(results)
  const sight = useRef<Sight>({ cursor: { x: 500, y: 500 } })
  const [message, setMessage] = useState('')
  const [unavailable, setUnavailable] = useState(false)
  const remaining = Math.max(0, round.deadline - round.serverNow)
  const [seconds, setSeconds] = useState(Math.ceil(remaining / 1000))
  const [initialAnchor] = useState(() => performance.now() - (round.serverNow - round.start))
  const anchor = useRef(initialAnchor)
  const duration = round.deadline - round.start
  const completed = results.samples.length === scene.shots
  const active = seconds > 0 && remaining > 0
  const playing = !pending && !completed && active && !unavailable

  // A fresh server reply can shorten the local display, never extend the round.
  useEffect(() => {
    anchor.current = Math.min(anchor.current, performance.now() - (round.serverNow - round.start))
    const tick = () => setSeconds(Math.max(0, Math.ceil((duration - performance.now() + anchor.current) / 1000)))
    const timer = window.setInterval(tick, 100)
    return () => clearInterval(timer)
  }, [round.start, round.serverNow, duration])
  useEffect(() => {
    if (seconds > 0) return
    discardDraft(key)
    const timeout = window.setTimeout(() => {
      void client.invalidateQueries({ queryKey: ['extensions', 'business-games'] })
    }, 3100)
    return () => clearTimeout(timeout)
  }, [seconds, client, key])

  useEffect(() => {
    const node = canvas.current
    if (!node) return
    const aim = sight.current
    const container = node.closest('details')
    let frame = 0, last = -Infinity
    let visible = true
    // A resumed round bypasses the capability probe in the start button.
    // Losing the actual canvas must also cancel any gesture in progress.
    const fail = () => {
      visible = false
      cancelAnimationFrame(frame)
      aim.press = undefined
      setUnavailable(true)
    }
    let draw: ReturnType<typeof createPainter>
    try { draw = createPainter(node, scene, sprites, round.seed) }
    catch { return fail() }
    if (!draw) return fail()
    const loop = (t: number) => {
      if (!node || !visible || (container && !container.open)) return
      if (t - last >= 1000 / 62) {
        const elapsed = Math.max(0, Math.min(duration, Math.floor(t - anchor.current)))
        try { draw(elapsed, aim, !!reduced) }
        catch { return fail() }
        last = t
      }
      const impact = aim.impact
      const animating = impact && !reduced && t - anchor.current < impact.at + impact.path.length * 10 + 500
      if (playing || animating) frame = requestAnimationFrame(loop)
    }
    function restart() {
      if (!node) return
      cancelAnimationFrame(frame)
      if (!visible || (container && !container.open)) {
        aim.press = undefined
        return
      }
      const size = Math.min(1200, Math.max(320, Math.round(node.clientWidth * (window.devicePixelRatio || 1))))
      if (node.width !== size) node.width = node.height = size
      last = -Infinity
      loop(performance.now())
    }
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(restart)
    const view = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(entries => {
      visible = entries[0]?.isIntersecting !== false
      restart()
    })
    resize?.observe(node)
    view?.observe(node)
    const cancel = () => { aim.press = undefined }
    node.addEventListener('contextlost', fail)
    window.addEventListener('blur', cancel)
    container?.addEventListener('toggle', restart)
    restart()
    return () => {
      cancelAnimationFrame(frame)
      resize?.disconnect()
      view?.disconnect()
      node.removeEventListener('contextlost', fail)
      window.removeEventListener('blur', cancel)
      container?.removeEventListener('toggle', restart)
    }
  }, [scene, sprites, round.seed, reduced, duration, playing, unavailable])

  function elapsed() {
    return Math.max(0, Math.floor(performance.now() - anchor.current))
  }
  function begin(pointer: number | 'keyboard', point: Point) {
    const at = elapsed()
    const aim = sight.current
    if (!playing || at >= duration || aim.press) return
    aim.keyboard = pointer === 'keyboard'
    aim.cursor = point
    aim.press = { ...point, at, pointer }
    setMessage('')
  }
  function end(pointer: number | 'keyboard', point: Point | null) {
    const aim = sight.current
    const press = aim.press
    if (!press || press.pointer !== pointer) return
    aim.press = undefined
    const at = elapsed()
    if (!playing || !point || at > duration) return
    aim.cursor = point
    const sample: Sample37 = [press.x, press.y, point.x, point.y, press.at, at]
    const result = appendShot(scene, round.seed, input.current, sample)
    if (!result) {
      const previous = input.current.samples.at(-1)?.[5]
      const fast = previous !== undefined && at - previous < scene.intervalMs
      setMessage(fast ? (ru ? 'Подождите перед следующим ходом.' : 'Wait before the next move.')
        : (ru ? 'Жест не засчитан. ' : 'Gesture not counted. ') + hints(scene, ru))
      return
    }
    const { next, shot } = result
    aim.impact = { ...shot, point, at }
    input.current = next
    setResults(next)
    saveDraft(key, next.samples)
    const mark = shot.delta > 0 ? '+' + shot.delta : shot.delta < 0 ? String(shot.delta) : ru ? 'Мимо' : 'Miss'
    setMessage(mark)
    if (next.samples.length === scene.shots) finish(round.id, next.samples)
  }
  function keyDown(event: KeyboardEvent<HTMLCanvasElement>) {
    if (!playing || event.altKey || event.ctrlKey || event.metaKey) return
    const aim = sight.current
    if (aim.press && aim.press.pointer !== 'keyboard') return
    if (event.key === 'Escape') {
      aim.press = undefined
      return
    }
    if (Object.hasOwn(arrows, event.key)) {
      event.preventDefault()
      const [x, y] = arrows[event.key]
      const step = event.shiftKey ? 5 : 50
      aim.keyboard = true
      aim.cursor = { x: clamp(aim.cursor.x + x * step), y: clamp(aim.cursor.y + y * step) }
      setMessage('X ' + aim.cursor.x + ' · Y ' + aim.cursor.y)
    } else if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault()
      if (!event.repeat) begin('keyboard', aim.cursor)
    }
  }
  const fallback = ru
    ? 'Стрелки перемещают прицел. Shift уменьшает шаг. Пробел или Enter начинает жест, отпускание завершает его. Для броска или свайпа двигайте прицел, удерживая клавишу. Esc отменяет жест.'
    : 'Move with the arrow keys. Hold Shift for smaller steps. Hold Space or Enter to start, release to finish. For a swipe or launch, move while holding the key. Escape cancels.'
  return <section className="game37-round" data-round-scene={scene.id}>
    <h3 className="text-sm font-semibold"><bdi>{scene.title[ru ? 'ru' : 'en']}</bdi></h3>
    <div className="game37-hud">
      <span role="timer"><Timer size={15} aria-hidden />{seconds} {ru ? 'с' : 's'}</span>
      <span>{ru ? 'Счёт' : 'Score'} · {results.score}</span>
      <span>{results.samples.length} / {scene.shots}</span>
    </div>
    <progress max={scene.shots} value={results.samples.length} className="block h-1 w-full accent-(--brand-primary)"
      aria-label={ru ? 'Ходы' : 'Moves'} />
    <p id={help} className="game37-muted">{hints(scene, ru)} <span className="sr-only">{fallback}</span></p>
    {unavailable ? active && !completed && <>
      <p role="alert" className="game37-muted">{ru
        ? 'Не удалось отобразить поле. Время серии идёт.'
        : 'The board could not be displayed. The round timer is still running.'}</p>
      <button type="button" className="game37-primary" disabled={pending} onClick={() => setUnavailable(false)}>
        {ru ? 'Восстановить поле' : 'Restore board'}
      </button>
    </> : <canvas ref={canvas} width="600" height="600" className="game37-board" role="application"
      aria-label={ru ? 'Игровое поле' : 'Game board'} aria-describedby={help} aria-disabled={!playing}
      tabIndex={playing ? 0 : -1}
      onFocus={() => { if (!sight.current.press) sight.current.keyboard = true }}
      onBlur={() => { sight.current.keyboard = false; sight.current.press = undefined }}
      onKeyDown={keyDown}
      onKeyUp={e => {
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault()
          end('keyboard', sight.current.cursor)
        }
      }}
      onPointerDown={e => {
        if (!playing || !e.isPrimary || e.button !== 0 || sight.current.press) return
        const point = place(e)
        if (!point) return
        e.currentTarget.setPointerCapture?.(e.pointerId)
        begin(e.pointerId, point)
      }}
      onPointerMove={e => {
        const aim = sight.current
        if (aim.press?.pointer === e.pointerId) aim.cursor = place(e) ?? aim.cursor
      }}
      onPointerUp={e => end(e.pointerId, place(e))}
      onPointerCancel={e => end(e.pointerId, null)}
      onLostPointerCapture={e => end(e.pointerId, null)}
    />}
    <div className="game37-hud">
      <span>{ru ? 'Цель' : 'Goal'} · {scene.goal}</span>
      <span>{ru ? 'Попадания' : 'Hits'} · {results.hits}</span>
      <span role="status">{message}</span>
    </div>
    {completed && !pending && active && <button type="button" className="game37-primary"
      onClick={() => { if (elapsed() < duration) finish(round.id, results.samples) }}>{ru ? 'Повторить отправку' : 'Retry submission'}</button>}
    {seconds === 0 && <p role="status" className="game37-muted">{ru ? 'Время вышло. Проверяем результат…' : 'Time is up. Checking results…'}</p>}
    {playing && <details>
      <summary className="flex min-h-11 cursor-pointer items-center gap-2 text-sm"><Keyboard aria-hidden size={16} />
        {ru ? 'Клавиатура' : 'Keyboard controls'}
      </summary>
      <p className="game37-muted">{fallback}</p>
    </details>}
  </section>
}
