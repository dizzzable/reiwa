import { Trophy } from 'lucide-react'
import { seasonWindow37, type StudioView37 } from '@/lib/api-client/studio37'
import './game-studio.css'

type Props = {
  studio: Pick<StudioView37, 'serverNow' | 'rank' | 'prizeLabels' | 'standings'> & {
    config: Pick<StudioView37['config'], 'tournament' | 'scenes'>
  }
  locale: 'ru' | 'en'
  pending: boolean
  claim: () => void
}

export default function Season({ studio, locale, claim, pending }: Props) {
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
