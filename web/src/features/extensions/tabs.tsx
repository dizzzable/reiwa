import { lazy, Suspense, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { BarChart3, BookOpen, CircleHelp, Gamepad2, Gift, Star } from 'lucide-react'
import { Link, Navigate, useParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useSession } from '@/hooks/use-session'
import { useAccessMode } from '@/lib/use-access-mode'
import { apiClient } from '@/lib/api-client/transport'
import type { ProfileNotice } from '@/lib/api-client/profile'

import type { StudioApp, StudioState, Facts } from './studio'
const StudioView = lazy(() => import('./studio-view'))
const icons = { chart: BarChart3, book: BookOpen, help: CircleHelp, game: Gamepad2, gift: Gift, star: Star }
const NoticeList = lazy(() => import('../settings/profile-notices').then(m => ({ default: m.NoticeList })))
type Text = ProfileNotice['title']
type Tab = ProfileNotice & {
  app?: StudioApp; state?: StudioState; facts?: Facts
  revision: number; icon: keyof typeof icons; destination?: 'quests' | 'plans' | 'exchange'
  total: number; step: number; scored?: number; score?: number
  prompt?: { label: Text; choices: Text[] }
}
type Response = { accountId: string; cards: Tab[] }
const button = 'flex min-h-11 items-center gap-2 rounded-[var(--radius-pill)] border border-(--color-border-soft) bg-(--color-surface-high) px-4 py-2 text-start text-sm font-medium text-(--brand-foreground) motion-safe:transition-colors hover:border-(--brand-primary) disabled:opacity-60 [overflow-wrap:anywhere]'

export default function ExtensionTabs({ page = false }: { page?: boolean }) {
  return page ? <TabPage /> : <TabContent />
}

function TabPage() {
  const { tabId } = useParams()
  return <TabContent tabId={tabId} />
}

function TabContent({ tabId }: { tabId?: string }) {
  const page = !!tabId
  const { session } = useSession()
  const { known, restricted } = useAccessMode()
  const { i18n } = useTranslation()
  const ru = i18n.language.startsWith('ru')
  const locale = ru ? 'ru' : 'en'
  const accountId = session?.id
  const allowed = !!accountId && !session?.isBlocked && known && !restricted
  const query = useQuery({
    queryKey: ['extensions', 'tabs', accountId, page ? tabId : 'menu'],
    enabled: allowed, retry: false, gcTime: 0, staleTime: 0, refetchInterval: 30000,
    queryFn: async ({ signal }) => {
      const { data } = await apiClient.get<Response | null>('/me/extension-tabs', { signal, timeout: 4500 })
      return data && data.accountId === accountId && Array.isArray(data.cards) ? data.cards : []
    },
  })
  const tabs = allowed && query.isFetchedAfterMount && !query.isError && !query.isPaused ? query.data : undefined
  const current = page ? tabs?.find(tab => tab.id === tabId) : undefined
  if (page && (!allowed || !current)) {
    if (!known || (allowed && query.isFetching)) return null
    return <Navigate to="/dashboard" replace />
  }
  if (!tabs?.length || !accountId) return null
  return (
    <div className="mx-auto w-full max-w-[46rem] px-4 pt-4">
      <nav className="flex flex-wrap gap-2" aria-label={ru ? 'Разделы сервиса' : 'Service sections'}>
        {page && <Link to="/dashboard" className={button}>{ru ? 'На главную' : 'Home'}</Link>}
        {tabs.map(tab => {
          const Icon = icons[tab.icon] ?? Star
          return <Link key={tab.id} to={'/extensions/' + tab.id} aria-current={current?.id === tab.id ? 'page' : undefined}
            className={button + ' max-w-full aria-[current=page]:border-(--brand-primary)'}>
            <Icon aria-hidden className="size-4 shrink-0 text-(--brand-ink-text)" />
            <span>{tab.title[locale]}</span>
            {!!tab.total && <span className="text-xs tabular-nums text-(--brand-muted-foreground)">{tab.step}/{tab.total}</span>}
          </Link>
        })}
      </nav>
      {current && <div className="mt-4">
        <Suspense fallback={null}>{current.app ? <StudioView key={[accountId,current.id,current.revision].join(':')}
          scope={{ id: current.id, revision: current.revision, slot: 'cabinet.tabs' }}
          app={current.app} side="cabinet" locale={locale} state={current.state} facts={current.facts}
          save={async event => {
            try {
              const { data } = await apiClient.post<Response>('/me/extension-tabs', {
                accountId, id: current.id, revision: current.revision, event,
              }, { timeout: 5000 })
              if (data.accountId === accountId) return data.cards.find(c => c.id === current.id && c.revision === current.revision)?.state
            } catch (error) {
              void query.refetch()
              throw error
            }
          }} /> : <NoticeList inline locale={locale}
          notices={[{ ...current, actions: current.destination ? [current.destination] : undefined }]} />}</Suspense>
        {!!current.total && <Questions key={[accountId,current.id,current.revision,current.step].join(':')}
          accountId={accountId} tab={current} locale={locale} refresh={query.refetch} />}
      </div>}
    </div>
  )
}

function Questions({ accountId, tab, locale, refresh }: {
  accountId: string; tab: Tab; locale: 'ru' | 'en'; refresh: () => Promise<unknown>
}) {
  const [choice, setChoice] = useState<number>()
  const ru = locale === 'ru'
  const submit = useMutation({
    retry: false, gcTime: 0,
    mutationFn: async (index: number) => {
      await apiClient.post('/me/extension-tabs', {
        accountId, id: tab.id, revision: tab.revision, step: tab.step, choice: index,
      }, { timeout: 5000 })
    },
    onSettled: async () => { await refresh() },
  })
  return <section aria-live="polite" className="space-y-4 rounded-[var(--radius-card)] border border-(--color-border-soft) bg-(--color-surface) p-4 text-(--brand-foreground) [overflow-wrap:anywhere]">
    <progress className="block h-2 w-full accent-(--brand-primary)" max={tab.total} value={tab.step}
      aria-label={ru ? 'Сохранено ответов' : 'Saved answers'} />
    {tab.prompt ? <>
      <fieldset disabled={submit.isPending} className="grid gap-2">
        <legend className="mb-3 text-base font-semibold">{tab.prompt.label[locale]}</legend>
        {tab.prompt.choices.map((item, index) => <label key={index} className={button + ' cursor-pointer has-checked:border-(--brand-primary)'}>
          <input type="radio" name="answer" checked={choice === index} onChange={() => setChoice(index)} className="accent-(--brand-primary)" />
          {item[locale]}
        </label>)}
      </fieldset>
      <p className="text-xs text-(--brand-muted-foreground)">{ru ? 'Итоги видит оператор. После отправки ответ изменить нельзя.' : 'The operator sees totals. Submitted answers are final.'}</p>
      <button type="button" disabled={choice === undefined || submit.isPending}
        className="min-h-11 w-full rounded-[var(--radius-pill)] bg-(--brand-primary) px-4 text-sm font-semibold text-(--brand-primary-fg) disabled:opacity-50"
        onClick={() => choice !== undefined && submit.mutate(choice)}>{ru ? 'Отправить ответ' : 'Submit answer'}</button>
      {submit.isError && <p role="alert">{ru ? 'Не удалось подтвердить ответ. Повторите попытку.' : 'Could not confirm your answer. Try again.'}</p>}
    </> : <h2 className="font-semibold">{ru ? 'Ответы сохранены' : 'Answers saved'}
      {tab.scored && <span> · {ru ? 'Верно' : 'Correct'} {tab.score}/{tab.scored}</span>}
    </h2>}
  </section>
}
