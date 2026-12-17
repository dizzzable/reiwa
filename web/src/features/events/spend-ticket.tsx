import { useState } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { Ticket } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { SpendProgress } from '@/lib/api-client/contests'
import { formatDateTime } from '@/lib/utils'

interface Props {
  data: SpendProgress
  entered: boolean
  bonus: number
  max: number | null
}

function ticketHistory(data: SpendProgress) {
  const rows: (SpendProgress['history'][number] & { range: string })[] = []
  let end = data.spend
  for (const row of data.history) {
    const start = end - row.tickets + 1
    const range = row.tickets > 1 ? '#' + start + '–' + end : row.tickets === 1 ? '#' + end : '—'
    rows.push({ ...row, range })
    end -= row.tickets
  }
  return rows
}

export function SpendTicket({ data, entered, bonus, max }: Props) {
  const { t, i18n } = useTranslation()
  const reduced = useReducedMotion()
  const [last, setLast] = useState({ count: data.count, delta: 0 })
  if (last.count !== data.count) setLast({ count: data.count, delta: data.count - last.count })
  const format = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 2 })
  const money = (minor: string | number) => format.format(Number(minor) / 100) + ' ' + data.currency
  const rows = ticketHistory(data)
  return (
    <section className="space-y-3" data-testid="contest-tickets" aria-label={t('events.spend.title')}>
      <div className="relative flex overflow-hidden rounded-[var(--radius-card)] bg-[var(--brand-primary)] text-[color:var(--brand-primary-fg)]">
        <div className="min-w-0 flex-1 p-4">
          <p className="flex items-center gap-1.5 text-xs font-semibold">
            <Ticket className="size-4" aria-hidden />
            {t(entered ? 'events.spend.title' : 'events.spend.preview')}
          </p>
          <div className="flex items-center gap-3" aria-live="polite" aria-atomic="true">
            <motion.strong
              key={data.count}
              initial={last.delta && !reduced ? { opacity: 0.25, y: last.delta > 0 ? 8 : -5 } : false}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: reduced ? 0 : 0.3 }}
              className="text-4xl font-bold tracking-tight tabular-nums"
            >
              {data.count}
            </motion.strong>
            {last.delta !== 0 && !reduced && (
              <motion.span
                key={'change' + data.count}
                aria-hidden
                className="rounded-[var(--radius-pill)] bg-[var(--brand-primary-fg)] px-2 py-1 text-xs font-semibold text-[color:var(--brand-primary)]"
                initial={{ opacity: 0 }}
                animate={{ opacity: [0, 1, 1, 0] }}
                transition={{ duration: 2, times: [0, 0.12, 0.8, 1] }}
              >
                {last.delta > 0 ? '+' : '−'}
                {Math.abs(last.delta)}
              </motion.span>
            )}
          </div>
          <p className="text-xs">
            {t('events.spend.ticketCount')}
            {max !== null ? ' · ' + data.count + ' / ' + max : ''}
          </p>
        </div>
        <div
          aria-hidden
          className="relative flex w-16 shrink-0 flex-col items-center justify-center gap-1 border-l border-dashed border-current/40"
        >
          <span className="absolute -left-2 -top-2 size-4 rounded-full bg-[var(--color-surface-high)]" />
          <span
            className="h-12 w-9 opacity-80"
            style={{
              background:
                'repeating-linear-gradient(90deg,currentColor 0 1px,transparent 1px 3px,currentColor 3px 6px,transparent 6px 8px)',
            }}
          />
          <Ticket className="size-4" />
          <span className="absolute -bottom-2 -left-2 size-4 rounded-full bg-[var(--color-surface-high)]" />
        </div>
      </div>
      <div className="space-y-1.5 text-xs">
        <p className="theme-title text-sm font-medium">{t('events.spend.balance', { sum: money(data.total) })}</p>
        {data.mode === 'TOTAL' && (
          <div className="h-1.5 overflow-hidden rounded-full bg-[var(--color-border-soft)]" aria-hidden>
            <motion.div
              className="h-full origin-left rounded-full bg-[var(--brand-primary)]"
              initial={false}
              animate={{ scaleX: data.progress / 100 }}
              transition={{ duration: reduced ? 0 : 0.35 }}
            />
          </div>
        )}
        <p>
          {data.next === null
            ? t('events.spend.max')
            : t(data.mode === 'TOTAL' ? 'events.spend.needed' : 'events.spend.each', { sum: money(data.next) })}
        </p>
        {!entered && <p>{t('events.spend.join')}</p>}
        {!data.count && <p>{t('events.spend.zero')}</p>}
        {data.unpriced && <p>{t('events.spend.missing')}</p>}
      </div>
      <details className="space-y-2 text-xs">
        <summary className="cursor-pointer font-semibold">{t('events.spend.rules')}</summary>
        <p>{t('events.spend.staff', { entry: data.entry, spend: data.spend, referrals: data.referrals })}</p>
        <p>{t(data.mode === 'TOTAL' ? 'events.spend.totalHint' : 'events.spend.eachHint')}</p>
        <p>{t('events.spend.eligible')} · {data.purchases.map(kind => t(`events.spend.${kind}`)).join(', ')}</p>
        {data.tiers.map((tier) => (
          <p key={tier.from}>{t('events.spend.tier', { from: tier.from, sum: money(tier.priceMinor) })}</p>
        ))}
        {bonus > 0 && <p>{t('events.spend.perFriend', { count: bonus })}</p>}
        {max !== null && <p>{t('events.spend.cap', { max })}</p>}
        <p className="theme-muted">
          {t('events.spend.refundHint')} {t('events.spend.limitHint')}
        </p>
      </details>
      <details className="space-y-2 text-xs">
        <summary className="cursor-pointer font-semibold">{t('events.spend.log')}</summary>
        <p className="theme-muted">{t(rows.length ? 'events.spend.recent' : 'events.spend.empty')}</p>
        <ul className="max-h-64 space-y-2 overflow-auto">
          {rows.map((row, i) => (
            <li className="border-t border-[var(--color-border-soft)] pt-2" key={row.at + i}>
              <div className="flex flex-wrap justify-between gap-1">
                <span>{formatDateTime(new Date(row.at))}</span>
                <b>{row.range}</b>
              </div>
              <div>
                {row.unpriced ? t('events.spend.noRate') : money(row.amount)}
                {row.returned !== '0' && (
                  <span className="theme-muted"> · {t('events.spend.held', { sum: money(row.returned) })}</span>
                )}
              </div>
            </li>
          ))}
        </ul>
      </details>
    </section>
  )
}
