import { useCallback, useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useReducedMotion } from 'motion/react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { watchContest, type ContestView, type DrawReplay } from '@/lib/api-client'

export type Viewing = {
  contest: ContestView
  draw: DrawReplay
}

export function useContestReplay(items: ContestView[], fetching: boolean) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const reduce = useReducedMotion()
  const [viewing, setViewing] = useState<Viewing | null>(null)
  const [opening, setOpening] = useState<string | null>(null)
  const busy = useRef(false)
  const attempted = useRef(false)

  const open = useCallback(
    async (contest: ContestView, auto = false) => {
      const policy = contest.replay
      if (!policy || (policy.viewed && !policy.repeat) || busy.current) return
      busy.current = true
      attempted.current = true
      setOpening(contest.id)
      try {
        const draw = await watchContest(contest.id, auto)
        if (!draw?.rounds?.length) throw new Error('Empty replay')
        const key = ['contests']
        client.setQueryData<ContestView[]>(
          key,
          (list) =>
            list?.map((row) =>
              row.id !== contest.id ? row : { ...row, replay: { ...policy, autoplay: false, viewed: true } },
            ),
          { updatedAt: client.getQueryState(key)?.dataUpdatedAt },
        )
        setViewing({ contest, draw })
      } catch (error) {
        const status = (error as { response?: { status?: number } })?.response?.status
        if (status === 409 || status === 404) {
          void client.invalidateQueries({ queryKey: ['contests'] })
          if (!auto) toast.error(t(status === 409 ? 'events.replay.seen' : 'events.replay.unavailable'))
        } else toast.error(t('events.replay.failed'))
      } finally {
        busy.current = false
        setOpening(null)
      }
    },
    [client, t],
  )

  useEffect(() => {
    if (attempted.current || reduce || fetching || !items.length) return
    const latest = items
      .filter((c) => c.status === 'DRAWN' && c.replay?.autoplay && !c.replay.viewed)
      .sort((a, b) => Date.parse(b.replay!.drawnAt) - Date.parse(a.replay!.drawnAt))[0]
    if (!latest) return
    const start = () => {
      if (!attempted.current && !document.hidden) void open(latest, true)
    }
    start()
    document.addEventListener('visibilitychange', start)
    return () => document.removeEventListener('visibilitychange', start)
  }, [items, fetching, reduce, open])
  return { viewing, open, opening, close: () => setViewing(null) }
}
