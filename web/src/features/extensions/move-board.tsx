import { CircleDollarSign, Gift, Heart, Star, Target, Zap } from 'lucide-react'
import type { Game } from '@/lib/api-client/extension-game'
import './move-board.css'

const glyphs = { gift: Gift, star: Star, heart: Heart, bolt: Zap, coin: CircleDollarSign, target: Target }

function Roofs({ smoke }: { smoke: boolean }) {
  return <svg viewBox="0 0 96 76" aria-hidden className="w-full max-w-24">
    <g fill="currentColor">
      <path opacity=".5" d="M2 41 24 20l22 21v30H5V41Z" />
      <path d="M33 42 60 15l28 27v29H33Z" />
      <path d="M72 12h9v23h-9z" />
      <path fill="var(--color-surface)" d="M11 45h9v11h-9zm32 0h10v12H43zm24 0h10v12H67zM56 58h8v13h-8z" />
    </g>
    <path d="M2 40 24 19l11 11m-6 13 31-29 31 29" fill="none" stroke="var(--brand-foreground)" strokeWidth="4" strokeLinecap="round" />
    {smoke && <g fill="var(--brand-foreground)" className="move-smoke">
      <circle cx="76" cy="8" r="4" /><circle cx="68" cy="5" r="4" /><circle cx="62" cy="6" r="3" />
    </g>}
  </svg>
}

export function MoveBoard({ game, locked, locale, move, cost }: {
  game: Game; locked: boolean; locale: 'ru' | 'en'; move: (id: number) => void; cost: (amount: number) => string
}) {
  const board = game.board
  if (!board) return null
  return <div className="move-grid grid gap-2" style={{ gridTemplateColumns: 'repeat(' + board.columns + ', minmax(0, 1fr))' }}>
    {board.actions.map(({ glyph, meter, blocked }, index) => {
      const row = game.moves[index]
      const title = row.label[locale]
      const current = meter ? game.state[meter.counter] : 0
      const full = !!meter && current >= meter.goal
      const closed = blocked.some(rule => game.state[rule.counter] === rule.value)
      const Icon = glyph === 'roofs' || glyph === 'orb' ? Gift : glyphs[glyph]
      return <button key={index} type="button" data-move={index + 1} data-blocked={closed || full}
        className="move-control flex min-h-12 min-w-0 flex-col items-center justify-center gap-2 rounded-[var(--radius-item)] border border-(--color-border-soft) bg-(--color-surface-high) px-1 py-3 text-(--brand-ink-text) focus-visible:outline-2 focus-visible:outline-(--brand-ink) disabled:cursor-not-allowed"
        style={meter ? { gridColumn: '1 / -1' } : undefined}
        disabled={locked || closed || full || !game.remaining || (row.cost > 0 && game.points !== null && row.cost > game.points)}
        onClick={() => move(index + 1)}>
        {glyph === 'roofs' ? <Roofs smoke={closed} /> : glyph === 'orb' ?
          <span className="move-orb relative grid size-24 place-items-center overflow-hidden rounded-full">
            <span className="absolute inset-x-0 bottom-0 bg-(--brand-ink)/40 motion-safe:transition-[height]"
              style={{ height: Math.min(100, 100 * current / (meter?.goal ?? 1)) + '%' }} />
            <Icon className="relative size-9" aria-hidden />
          </span> : <Icon className="size-6" aria-hidden />}
        <span className="max-w-full text-xs font-medium text-(--brand-foreground) [overflow-wrap:anywhere]"><bdi>{title}</bdi></span>
        {meter && <span className="text-sm font-semibold tabular-nums">{current} / {meter.goal}</span>}
        {row.cost > 0 && <span className="text-xs">{cost(row.cost)}</span>}
        {(full || closed) && <span className="sr-only">{locale === 'ru' ? 'Недоступно' : 'Unavailable'}</span>}
      </button>
    })}
  </div>
}
