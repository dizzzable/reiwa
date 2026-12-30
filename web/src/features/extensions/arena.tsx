import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useReducedMotion } from 'motion/react'
import { Timer, Trophy } from 'lucide-react'
import type { Game } from '@/lib/api-client/extension-game'

type Arena = NonNullable<Game['arena']>
type Round = NonNullable<Arena['round']>
type Sample = [number, number, number]
type Props = {
  arena: Arena
  ru: boolean
  pending: boolean
  remaining: number
  start: () => void
  claim: () => void
  finish: (id: string, shots: Sample[]) => void
}
const button = 'min-h-11 w-full rounded-[var(--radius-pill)] bg-(--brand-primary) px-4 py-2 text-sm font-semibold text-(--brand-primary-fg) disabled:opacity-50'
const caption = 'text-xs leading-relaxed text-(--brand-muted-foreground)'

type Feedback = { x: number; y: number; at: number; hit: boolean }

function paint(canvas: HTMLCanvasElement, arena: Arena, index: number, time: number, shot?: Feedback) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const side = canvas.width
  const theme = getComputedStyle(canvas)
  const ink = theme.getPropertyValue('--brand-ink-text').trim() || theme.color
  const accent = theme.getPropertyValue('--brand-primary').trim() || ink
  ctx.setTransform(side / 1000, 0, 0, side / 1000, 0, 0)
  ctx.clearRect(0, 0, 1000, 1000)
  const circle = (x: number, y: number, radius: number) => {
    ctx.beginPath()
    ctx.arc(x, y, radius, 0, Math.PI * 2)
    ctx.fill()
  }
  const palette = { ink, accent, text: theme.color, surface: theme.backgroundColor }
  const layers = (board: boolean, active: boolean, radius: number) => {
    for (const layer of arena.artwork ?? []) {
      if ((layer.on === 'board') !== board || (layer.on === 'active' && !active) || (layer.on === 'idle' && active)) continue
      ctx.save()
      ctx.globalAlpha = layer.opacity / 100
      ctx.fillStyle = palette[layer.tone]
      ctx.scale(radius / 100, radius / 100)
      if (layer.motion === 'spin') ctx.rotate(time / 1600)
      if (layer.motion === 'float') ctx.translate(0, Math.sin(time / 550) * 7)
      if (layer.motion === 'pulse') ctx.globalAlpha *= .8 + .2 * Math.cos(time / 360)
      ctx.beginPath()
      for (const [x, y] of layer.points) ctx.lineTo(x, y)
      ctx.closePath()
      ctx.fill()
      ctx.restore()
    }
  }
  ctx.save()
  ctx.translate(500, 500)
  layers(true, false, 500)
  ctx.restore()
  if (arena.scene === 'rooftops') {
    const sky = ctx.createLinearGradient(0, 0, 0, 1000)
    sky.addColorStop(0, accent)
    sky.addColorStop(1, theme.backgroundColor)
    ctx.globalAlpha = .14
    ctx.fillStyle = sky
    ctx.fillRect(0, 0, 1000, 1000)
    ctx.fillStyle = ink
    ctx.globalAlpha = .7
    circle(866, 112, 42)
    ctx.fillStyle = theme.backgroundColor
    circle(885, 96, 38)
    for (let i = 0; i < 13; i++) {
      const height = 50 + (i * 43) % 110
      ctx.fillStyle = ink
      ctx.globalAlpha = .09
      ctx.fillRect(i * 80, 1000 - height, 74, height)
      ctx.globalAlpha = .3
      for (let j = 0; j < 3; j++) ctx.fillRect(i * 80 + 10 + j * 20, 1018 - height, 9, 14)
    }
  }
  ctx.fillStyle = ink
  for (let i = 0; i < 40; i++) {
    ctx.globalAlpha = .12 + (i % 5) * .05
    circle((i * 163) % 1000, (i * 113 + time * .018) % 1000, 2 + i % 4)
  }
  arena.targets.forEach(({ x, y, radius }, i) => {
    const active = i === index
    const r = Math.min(radius, 120)
    ctx.save()
    ctx.translate(x, y)
    ctx.fillStyle = active ? accent : ink
    ctx.globalAlpha = active ? .22 : .08
    circle(0, 0, radius)
    ctx.globalAlpha = active ? 1 : .35
    ctx.strokeStyle = ink
    ctx.lineWidth = 6
    if (arena.scene === 'rooftops') {
      ctx.fillRect(-r * .62, 0, r * 1.24, r * .8)
      ctx.fillRect(r * .27, -r * .62, r * .21, r * .6)
      ctx.beginPath()
      ctx.moveTo(-r * .84, 0)
      ctx.lineTo(0, -r * .65)
      ctx.lineTo(r * .84, 0)
      ctx.fill()
      ctx.fillStyle = theme.backgroundColor
      for (const n of [-.42, .12]) ctx.fillRect(n * r, .18 * r, r * .3, r * .34)
      if (active) {
        ctx.fillStyle = ink
        for (let j = 0; j < 4; j++) {
          const phase = ((time / 1600 + j / 4) % 1)
          ctx.globalAlpha = 1 - phase
          circle((.36 + .15 * Math.sin(phase * 7)) * r, -(.73 + .88 * phase) * r, (.09 + .12 * phase) * r)
        }
      }
    } else if (arena.scene === 'orbit') {
      circle(0, 0, r * .55)
      ctx.beginPath()
      ctx.ellipse(0, 0, r * .91, r * .29, -.48, 0, Math.PI * 2)
      ctx.stroke()
    } else if (arena.scene === 'garden') {
      for (let j = 0; j < 6; j++) {
        ctx.rotate(Math.PI / 3)
        circle(0, r * .43, r * .26)
      }
      circle(0, 0, r * .19)
    } else if (arena.scene === 'arcade') {
      ctx.fillRect(-r * .42, -r * .42, r * .84, r * .84)
      ctx.strokeRect(-r * .65, -r * .65, r * 1.3, r * 1.3)
    }
    layers(false, active, radius)
    if (active) {
      ctx.globalAlpha = .9
      ctx.beginPath()
      ctx.arc(0, 0, radius * (.94 + .04 * Math.sin(time / 160)), 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.restore()
  })
  if (shot) {
    const phase = Math.max(0, (time - shot.at) / 400)
    if (phase < 1) {
      ctx.globalAlpha = 1 - phase
      ctx.strokeStyle = shot.hit ? ink : theme.color
      ctx.lineWidth = 9
      ctx.beginPath()
      if (shot.hit) ctx.arc(shot.x, shot.y, 26 + phase * 90, 0, Math.PI * 2)
      else {
        ctx.moveTo(shot.x - 26, shot.y - 26)
        ctx.lineTo(shot.x + 26, shot.y + 26)
        ctx.moveTo(shot.x + 26, shot.y - 26)
        ctx.lineTo(shot.x - 26, shot.y + 26)
      }
      ctx.stroke()
    }
  }
  ctx.globalAlpha = 1
}

function Board({ arena, round, pending, finish, ru }: Props & { round: Round }) {
  const client = useQueryClient()
  const canvas = useRef<HTMLCanvasElement>(null)
  const reduced = useReducedMotion()
  const shots = useRef<Sample[]>([])
  const feedback = useRef<Feedback | undefined>(undefined)
  const [hits, setHits] = useState(0)
  const [offset] = useState(() => performance.now() - (round.serverNow - round.start))
  const [turn, setTurn] = useState(0)
  const [seconds, setSeconds] = useState(Math.max(0, Math.ceil((round.deadline - round.serverNow) / 1000)))
  useEffect(() => {
    if (seconds !== 0) return
    const refresh = window.setTimeout(() => {
      void client.invalidateQueries({ queryKey: ['extensions', 'business-games'] })
    }, 3200)
    return () => clearTimeout(refresh)
  }, [seconds, client])
  const target = round.targets[turn]
  const playing = seconds > 0 && turn < arena.shots && !pending
  useEffect(() => {
    const update = () => setSeconds(Math.max(0, Math.ceil(arena.seconds - (performance.now() - offset) / 1000)))
    const timer = window.setInterval(update, 150)
    return () => clearInterval(timer)
  }, [arena.seconds, offset])
  useEffect(() => {
    const el = canvas.current
    if (!el) return
    const size = Math.min(1200, Math.max(320, Math.round(el.clientWidth * (window.devicePixelRatio || 1))))
    el.width = size
    el.height = size
    let frame = 0, last = -Infinity
    function draw(time: number) {
      if (!el) return
      if (time - last >= 32) {
        paint(el, arena, playing ? target : -1, reduced ? 0 : time, reduced ? undefined : feedback.current)
        last = time
      }
      if (!reduced && playing) frame = requestAnimationFrame(draw)
    }
    draw(performance.now())
    return () => cancelAnimationFrame(frame)
  }, [target, reduced, arena, playing])
  function shoot(x: number, y: number) {
    const at = Math.floor(performance.now() - offset)
    const previous = shots.current.at(-1)
    if (!playing || shots.current.length !== turn || at < 0 || at > arena.seconds * 1000 ||
      (previous && at - previous[2] < arena.intervalMs)) return
    const px = Math.max(0, Math.min(1000, Math.round(x)))
    const py = Math.max(0, Math.min(1000, Math.round(y)))
    const zone = arena.targets[target]
    const hit = (zone.x - px) ** 2 + (zone.y - py) ** 2 <= zone.radius ** 2
    feedback.current = { x: px, y: py, hit, at: performance.now() }
    if (hit) setHits(value => value + 1)
    shots.current.push([px, py, at])
    setTurn(shots.current.length)
    if (shots.current.length === arena.shots) finish(round.id, [...shots.current])
  }
  return <div className="space-y-2">
    <div className="flex items-center justify-between gap-2 text-sm tabular-nums">
      <span className="inline-flex items-center gap-1"><Timer aria-hidden className="size-4" />{seconds} {ru ? 'с' : 's'}</span>
      <span className="text-(--brand-ink-text)" role="status">{ru ? 'Попадания' : 'Hits'} · {hits}</span>
      <span>{turn} / {arena.shots}</span>
    </div>
    <progress max={arena.shots} value={turn} className="block h-1 w-full accent-(--brand-primary)" aria-label={ru ? 'Броски' : 'Shots'} />
    <canvas ref={canvas} width="600" height="600" className="block aspect-square w-full touch-manipulation rounded-[var(--radius-card)] bg-(--color-surface-high)"
      aria-label={ru ? 'Игровое поле' : 'Game board'}
      onPointerDown={event => {
        if (!event.isPrimary || event.button !== 0) return
        const rect = event.currentTarget.getBoundingClientRect()
        shoot((event.clientX - rect.x) * 1000 / rect.width, (event.clientY - rect.y) * 1000 / rect.height)
      }} />
    {playing && <details>
      <summary className="cursor-pointer py-2 text-sm">{ru ? 'Управление кнопками' : 'Button controls'}</summary>
      <p className={caption} aria-live="polite">{ru ? 'Цель' : 'Target'} · {target + 1}</p>
      <div className="grid grid-cols-5 gap-1">{arena.targets.map(({ x, y }, i) =>
        <button type="button" className="min-h-11 rounded-[var(--radius-item)] bg-(--color-surface-high)" key={i}
          onClick={() => shoot(x, y)}>{i + 1}</button>)}</div>
    </details>}
    {turn === arena.shots && !pending && seconds > 0 &&
      <button type="button" className={button} onClick={() => finish(round.id, [...shots.current])}>{ru ? 'Повторить отправку' : 'Retry submission'}</button>}
    {seconds === 0 && <p role="status" className={caption}>{ru ? 'Время вышло. Обновляем результат…' : 'Time is up. Refreshing…'}</p>}
  </div>
}

export function Arcade(props: Props) {
  const { arena, ru, pending, remaining, start, claim } = props
  return <div className="grid gap-3">
    {!arena.round && <p className={caption}>{ru
      ? 'Нажимайте на выделенные цели. Завершите всю серию. Попытка списывается при старте.'
      : 'Tap the highlighted targets and complete the series. Starting uses one attempt.'}</p>}
    {!arena.round && <div className="flex flex-wrap gap-3 text-sm font-medium">
      <span>{arena.seconds} {ru ? 'с' : 's'}</span>
      <span>{ru ? 'Порог' : 'Target'} · {arena.threshold} / {arena.shots}</span>
    </div>}
    {arena.round ? <Board key={arena.round.id} {...props} round={arena.round} /> : <>
      {arena.lastHits !== null && <p role="status" className={caption}>{ru ? 'Попаданий' : 'Hits'} · {arena.lastHits} / {arena.shots}</p>}
      <button type="button" disabled={pending || !remaining} className={button} onClick={start}>{ru ? 'Начать серию' : 'Start round'}</button>
      {arena.rank !== null && <button type="button" className={button} disabled={pending} onClick={claim}>
        <Trophy aria-hidden className="mr-2 inline size-4" />{ru ? 'Забрать код за место' : 'Claim code for place'} #{arena.rank}
      </button>}
    </>}
    {arena.dailyCodes.length > 0 && <p className={caption}>{ru
      ? 'Призовых мест в сутки по попаданиям — ' + arena.dailyCodes.length + '. Итоги в 00:00 UTC. Заберите код в течение следующих суток.'
      : 'Daily prizes by hits · ' + arena.dailyCodes.length + '. Results at 00:00 UTC. Claim your code the following day.'}</p>}
  </div>
}
