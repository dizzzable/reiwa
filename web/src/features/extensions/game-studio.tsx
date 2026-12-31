import { useState } from 'react'
import { Crosshair, Hand, MoveUpRight, Play, Timer, Trophy, Zap } from 'lucide-react'
import { seasonWindow37, type Sample37, type Scene37, type StudioView37 } from '@/lib/api-client/studio37'
import { StudioRound } from './studio-round'
import './game-studio.css'

type Props = {
  studio: StudioView37
  gameId: string
  revision: number
  locale: 'ru' | 'en'
  remaining: number
  pending: boolean
  start: (id: string) => void
  finish: (roundId: string, samples: Sample37[]) => void
  claim: () => void
}
const icon = { tap: Crosshair, swipe: MoveUpRight, hold: Hand, launch: Zap }

function SceneOption({ scene, selected, ru, disabled, choose }: {
  scene: Scene37; selected: boolean; ru: boolean; disabled: boolean; choose: () => void
}) {
  const Icon = icon[scene.gesture]
  const title = scene.title[ru ? 'ru' : 'en']
  const action = {
    tap: ru ? 'Касание' : 'Tap', swipe: ru ? 'Свайп' : 'Swipe',
    hold: ru ? 'Удержание' : 'Hold', launch: ru ? 'Бросок' : 'Launch',
  }[scene.gesture]
  return <button type="button" className="game37-option" aria-pressed={selected} disabled={disabled}
    onClick={choose} data-scene={scene.id}>
    <span className="game37-mark"><Icon aria-hidden size={19} /></span>
    <span className="min-w-0 flex-1 text-start">
      <bdi className="block text-sm font-semibold">{title}</bdi>
      <span className="game37-muted">{action} · {ru ? 'Ходов' : 'Moves'} {scene.shots}</span>
    </span>
    <span className="inline-flex shrink-0 items-center gap-1 text-xs tabular-nums"><Timer size={14} aria-hidden />{scene.seconds} {ru ? 'с' : 's'}</span>
  </button>
}

function Season({ studio, locale, claim, pending }: Pick<Props, 'studio' | 'locale' | 'claim' | 'pending'>) {
  const ru = locale === 'ru'
  const tournament = studio.config.tournament
  if (!tournament) return null
  const period = studio.serverNow === undefined ? undefined : seasonWindow37(tournament, studio.serverNow)
  const included = tournament.sceneIds?.map(id => studio.config.scenes.find(s => s.id === id)?.title[locale])
  const date = (millis: number) => new Date(millis).toLocaleDateString(locale, {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  })
  const scoring = tournament.scoring === 'best'
    ? (ru ? 'Лучший результат' : 'Best score')
    : (ru ? 'Сумма очков' : 'Total score')
  return <section className="game37-season">
    <h3 className="flex items-center gap-2 text-sm font-semibold"><Trophy size={18} aria-hidden />
      {ru ? 'Турнир' : 'Tournament'}
    </h3>
    <p className="game37-muted">{scoring} · {ru ? 'Дней в сезоне' : 'Days per season'} {tournament.days} · UTC</p>
    {period && <p className="game37-muted">{period.active
      ? (ru ? 'До ' : 'Until ') + date(period.end)
      : (ru ? 'Начало ' : 'Starts ') + date(period.start)} · 00:00 UTC</p>}
    {included && <p className="game37-muted [overflow-wrap:anywhere]">{ru ? 'Зачётные игры' : 'Ranked games'} · {included.join(', ')}</p>}
    {studio.rank !== null && <button type="button" className="game37-primary" disabled={pending} onClick={claim}>
      {ru ? 'Забрать приз за прошлый сезон' : 'Claim previous season prize'} · #{studio.rank}
    </button>}
    {studio.standings.length > 0 ? <ol aria-label={ru ? 'Текущий сезон' : 'Current season'} className="grid gap-1 text-sm tabular-nums">
      {studio.standings.map(({ rank, score, self }) =>
        <li key={rank} className="game37-rank" aria-current={self || undefined}>
          <span>#{rank} {self && (ru ? '· Вы' : '· You')}</span><strong>{score.toLocaleString(locale)}</strong>
        </li>)}
    </ol> : <p className="game37-muted">{ru ? 'В этом сезоне ещё нет результатов.' : 'No scores yet this season.'}</p>}
    <details>
      <summary className="cursor-pointer py-3 text-sm font-medium">{ru ? 'Призовых мест' : 'Prize places'} · {tournament.prizes.length}</summary>
      <ol className="space-y-2 pb-2 text-sm">
        {tournament.prizes.map((_, i) => <li key={i}>#{i + 1} · <bdi>{studio.prizeLabels?.[i]?.[locale] ??
          (ru ? 'Награда турнира' : 'Tournament prize')}</bdi></li>)}
      </ol>
      <p className="game37-muted">{ru
        ? 'После завершения сезона заберите приз здесь до окончания следующего сезона.'
        : 'After the season ends, claim your prize here before the following season ends.'}</p>
    </details>
  </section>
}

export default function GameStudio({ studio, gameId, revision, locale, remaining, pending, start, finish, claim }: Props) {
  const { config, round } = studio
  const ru = locale === 'ru'
  const [picked, setPicked] = useState(config.scenes[0].id)
  const [unsupported, setUnsupported] = useState(false)
  function launch(id: string) {
    // Do not spend a turn when the WebView forbids drawing on a canvas.
    try {
      if (!document.createElement('canvas').getContext('2d')) return setUnsupported(true)
    } catch { return setUnsupported(true) }
    setUnsupported(false)
    start(id)
  }
  const scene = config.scenes.find(item => item.id === (round ? round.sceneId : picked))
  if (round) return scene ? <StudioRound key={round.id} scene={scene} round={round} sprites={config.sprites}
    gameId={gameId} revision={revision} ru={ru} pending={pending} finish={finish} /> : null

  return <div className="grid min-w-0 gap-3" data-game-studio="">
    {studio.lastScore !== null && <p role="status" className="game37-result">
      {ru ? 'Последняя серия' : 'Last round'} <strong>{studio.lastScore.toLocaleString(locale)}</strong>
    </p>}
    <div role="group" aria-label={ru ? 'Выбор игры' : 'Choose game'} className="grid gap-2">
      {config.scenes.map(s => <SceneOption key={s.id} scene={s} ru={ru} disabled={pending}
        selected={scene === s} choose={() => setPicked(s.id)} />)}
    </div>
    {scene && <>
      <p className="game37-muted">{ru ? 'Цель' : 'Goal'} · {scene.goal.toLocaleString(locale)}.
        {' '}{ru ? 'Старт расходует попытку. Завершите все ходы до конца серии.' :
          'Starting uses one attempt. Complete all moves before time runs out.'}</p>
      <button type="button" className="game37-primary" disabled={pending || !remaining} onClick={() => launch(scene.id)}>
        <Play size={16} aria-hidden />{remaining ? ru ? 'Начать серию' : 'Start round' : ru ? 'Попытки закончились' : 'No turns left'}
      </button>
    </>}
    {unsupported && <p role="alert" className="game37-muted">{ru
      ? 'Не удалось подготовить поле. Попробуйте другой браузер. Попытка сохранена.'
      : 'The board is unavailable in this browser. Your attempt has not been used.'}</p>}
    <Season studio={studio} locale={locale} pending={pending} claim={claim} />
  </div>
}
