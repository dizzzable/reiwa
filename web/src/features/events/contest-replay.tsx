import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { useReducedMotion } from 'motion/react'
import {
  ArrowRight,
  Check,
  Crown,
  Disc3,
  ListOrdered,
  Pause,
  Play,
  SkipForward,
  Ticket,
  Tickets,
  Trophy,
} from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { pickLocalized } from '@/lib/pick-localized'
import type { ReplayRound } from '@/lib/api-client'
import { PrizeBurst } from '@/features/wheel/components/prize-burst'
import type { Viewing } from './use-contest-replay'
import './contest-replay.css'

const serial = (value: number) => String(value).padStart(4, '0')
const spinMs = 4200
const css = (props: Record<string, string>) => props as CSSProperties

// Anonymous slices when odds are private. The server never sends hidden weights.
function ReplayWheel({ round, shown }: { round: ReplayRound; shown: boolean }) {
  const sectors = round.sectors ?? Array.from({ length: 12 }, (_, i) => ({ fraction: 1 / 12, color: i }))
  const landing = round.landing ?? ((round.color % 12) + 0.5) / 12
  const slices = sectors.map((sector, i) => {
    const start = sectors.slice(0, i).reduce((sum, s) => sum + s.fraction, 0)
    return { ...sector, start }
  })
  return (
    <div className="cr-wheel" style={css({ '--turn': 1440 - landing * 360 + 'deg' })}>
      <div className="cr-disk">
        {slices.map(({ fraction, start, color }, i) => (
          <div
            key={i}
            style={css({
              '--arc': fraction * 360 + 'deg',
              '--from': start * 360 + 'deg',
              '--tint': color * 47 + 'deg',
              '--value': i % 2 === 0 ? '76%' : '50%',
            })}
            className="cr-sector"
          />
        ))}
        {slices.map(({ fraction, start }, i) => {
          if (fraction < 0.069) return null
          const a = (start + fraction / 2) * Math.PI * 2
          return (
            <span
              key={i}
              className="cr-mark"
              style={{ left: 50 + 36 * Math.sin(a) + '%', top: 50 - 36 * Math.cos(a) + '%' }}
            >
              <Ticket />
            </span>
          )
        })}
      </div>
      <div className="cr-medal">{shown ? <Crown /> : <Trophy />}</div>
      <i className="cr-pin" />
    </div>
  )
}

function ReplayDrum({ round, shown }: { round: ReplayRound; shown: boolean }) {
  return (
    <div className="cr-track">
      <i className="cr-pin" />
      <div className="cr-reel">
        {Array.from({ length: 30 }, (_, i) => {
          const id = round.reel?.[i]
          const selected = i === 26 && shown
          return (
            <div
              key={i}
              className="cr-ticket"
              data-selected={selected}
              style={css({ left: (i - 26) * 100 + '%', '--tint': (i - 26 + round.color) * 47 + 'deg' })}
            >
              <div className="cr-ticket-head">
                {selected ? <Crown /> : <Ticket />}
                {id != null && <span>№ {serial(id)}</span>}
              </div>
              <div className="cr-stamp">{selected ? <Trophy /> : <Ticket />}</div>
              <div className="cr-perforation" />
              <div className="cr-code" />
            </div>
          )
        })}
      </div>
      <i className="cr-pin cr-bottom" />
    </div>
  )
}

function useRoundText() {
  const { t, i18n } = useTranslation()
  return (round: ReplayRound) => {
    const name = round.mine ? t('events.replay.me') : round.name || t('events.replay.anon')
    const prize = pickLocalized(round.prizeTitle, i18n.language, t('events.replay.prize'))
    const share = round.chance
    const percent =
      share == null ? null : new Intl.NumberFormat(i18n.language, { style: 'percent', maximumFractionDigits: 2 })
    const chance =
      share != null && percent
        ? share < 0.0001
          ? '<' + percent.format(0.0001)
          : share > 0.9999 && share < 1
            ? '>' + percent.format(0.9999)
            : percent.format(share)
        : null
    const details = [
      round.serial != null ? t('events.replay.ticket', { number: serial(round.serial) }) : null,
      chance ? t('events.replay.chance', { percent: chance }) : null,
    ]
      .filter(Boolean)
      .join(' · ')
    return { name, prize, details }
  }
}

export function ContestReplay({ viewing, onClose }: { viewing: Viewing; onClose: () => void }) {
  const { contest, draw } = viewing
  const { t, i18n } = useTranslation()
  const reduce = useReducedMotion()
  const text = useRoundText()
  const [mode, setMode] = useState(draw.style)
  const [index, setIndex] = useState(0)
  const [revealed, setRevealed] = useState(false)
  const [paused, setPaused] = useState(false)
  const [hidden, setHidden] = useState(() => document.hidden)
  useEffect(() => {
    const onVisibilityChange = () => setHidden(document.hidden)
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => document.removeEventListener('visibilitychange', onVisibilityChange)
  }, [])
  const rounds = draw.rounds
  const round = rounds[index]
  const shown = !!reduce || revealed
  const summary = () => {
    setIndex(rounds.length)
    setPaused(false)
  }
  const advance = () => {
    setRevealed(false)
    setIndex((i) => i + 1)
  }

  const clock = useRef({ key: '', left: 0 })
  useEffect(() => {
    if (!round || reduce || paused || hidden) return
    const key = mode + '-' + index + '-' + revealed
    const duration = revealed ? (round.mine ? 4600 : 3000) : spinMs
    if (clock.current.key !== key) clock.current = { key, left: duration }
    const start = performance.now()
    const timer = window.setTimeout(() => {
      if (!revealed) setRevealed(true)
      else {
        setRevealed(false)
        setIndex((i) => i + 1)
      }
    }, clock.current.left)
    return () => {
      window.clearTimeout(timer)
      clock.current.left = Math.max(0, clock.current.left - (performance.now() - start))
    }
  }, [round, reduce, paused, hidden, revealed, index, mode])

  const title = pickLocalized(contest.title, i18n.language, t('events.unnamed'))
  const winner = round ? text(round) : null
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) onClose()
      }}
    >
      <DialogContent className="cr-dialog">
        <header className="pr-8">
          <DialogTitle className="theme-title break-words text-base">{title}</DialogTitle>
          <DialogDescription className="theme-muted mt-1 text-xs">{t('events.replay.replay')}</DialogDescription>
        </header>
        {round && winner ? (
          <>
            <div className="cr-heading">
              <div className="cr-eyebrow">{t('events.replay.round', { place: round.place, total: rounds.length })}</div>
              <h2 className="theme-title">{winner.prize}</h2>
            </div>
            <div
              key={index + '-' + mode}
              aria-hidden
              className="cr-stage"
              data-shown={shown}
              data-paused={paused || hidden}
              style={css({ '--duration': spinMs + 'ms' })}
            >
              {mode === 'DRUM' ? (
                <ReplayDrum round={round} shown={shown} />
              ) : (
                <ReplayWheel round={round} shown={shown} />
              )}
              {shown && !reduce && (
                <div className="pointer-events-none absolute inset-0">
                  <PrizeBurst
                    rarity={round.mine ? 'LEGENDARY' : 'EPIC'}
                    spinId={contest.id + '-' + round.place}
                    muted={!round.mine || contest.myResult?.held === true}
                  />
                </div>
              )}
            </div>
            <div className="cr-winner" role="status" aria-atomic="true">
              {shown ? (
                <>
                  <strong className="theme-title">{round.mine ? t('events.replay.mine') : winner.name}</strong>
                  {winner.details && <span className="theme-muted">{winner.details}</span>}
                </>
              ) : (
                <span className="theme-muted">{t('events.replay.spin')}</span>
              )}
            </div>
            <div className="cr-controls">
              <button className="cr-primary" onClick={() => (shown ? advance() : setRevealed(true))}>
                {shown ? <ArrowRight /> : <SkipForward />}
                {t(
                  !shown
                    ? 'events.replay.skip'
                    : index + 1 === rounds.length
                      ? 'events.replay.all'
                      : 'events.replay.next',
                )}
              </button>
              {!reduce && (
                <button
                  className="cr-pause"
                  aria-pressed={paused}
                  aria-label={t(paused ? 'events.replay.resume' : 'events.replay.pause')}
                  onClick={() => setPaused((v) => !v)}
                >
                  {paused ? <Play /> : <Pause />}
                </button>
              )}
            </div>
            {(!shown || index + 1 < rounds.length) && (
              <button className="cr-plain" onClick={summary}>
                <ListOrdered />
                {t('events.replay.all')}
              </button>
            )}
          </>
        ) : (
          <>
            <h2 className="theme-title text-lg font-bold">{t('events.replay.results')}</h2>
            <ol className="cr-list">
              {rounds.map((r) => {
                const w = text(r)
                return (
                  <li key={r.place} data-mine={r.mine}>
                    <span className="cr-place">{r.place}</span>
                    <div>
                      <strong className="theme-title">{w.name}</strong>
                      <p>{w.prize}</p>
                      {w.details && <p className="theme-muted text-xs">{w.details}</p>}
                    </div>
                    {r.mine && <Crown aria-hidden />}
                  </li>
                )
              })}
            </ol>
            {contest.replay?.repeat && (
              <div className="cr-restart">
                <p className="theme-muted text-center text-xs">{t('events.replay.startOther')}</p>
                <div className="cr-controls">
                  {(['WHEEL', 'DRUM'] as const).map((m) => (
                    <button
                      key={m}
                      onClick={() => {
                        clock.current.key = ''
                        setMode(m)
                        setIndex(0)
                        setRevealed(false)
                        setPaused(false)
                      }}
                    >
                      {m === 'WHEEL' ? (
                        <>
                          <Disc3 />
                          {t('events.replay.wheel')}
                        </>
                      ) : (
                        <>
                          <Tickets />
                          {t('events.replay.drum')}
                        </>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <button className="cr-primary" onClick={onClose}>
              <Check />
              {t('events.replay.done')}
            </button>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
