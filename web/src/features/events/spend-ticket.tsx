import { useId, useState, type ReactNode } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { ChevronDown, CircleAlert, CircleCheck, ListChecks, ReceiptText, Ticket, type LucideIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { SpendProgress } from '@/lib/api-client/contests'
import { formatDateTime } from '@/lib/utils'

interface Props {
  data: SpendProgress
  entered: boolean
  ended: boolean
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

function TicketDetails({
  group,
  icon: Icon,
  label,
  children,
}: {
  group: string
  icon: LucideIcon
  label: string
  children: ReactNode
}) {
  return (
    <details name={group} className="group border-t border-(--color-border-soft)">
      <summary className="theme-title flex min-h-11 cursor-pointer list-none items-center gap-2 py-2 font-medium [&::-webkit-details-marker]:hidden">
        <Icon className="size-4 shrink-0 text-(--brand-ink)" aria-hidden />
        {label}
        <ChevronDown
          aria-hidden
          className="theme-muted ml-auto size-4 shrink-0 group-open:rotate-180 motion-safe:transition-transform"
        />
      </summary>
      <div className="space-y-3 pb-3">{children}</div>
    </details>
  )
}

export function SpendTicket({ data, entered, ended, bonus, max }: Props) {
  const group = useId()
  const { t, i18n } = useTranslation()
  const reduced = useReducedMotion()
  const [last, setLast] = useState({ count: data.count, delta: 0 })
  if (last.count !== data.count) setLast({ count: data.count, delta: data.count - last.count })
  const format = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 2 })
  const currency = data.currency === 'RUB' ? '₽' : data.currency
  const money = (minor: string | number) => format.format(Number(minor) / 100) + '\u00a0' + currency
  const rows = ticketHistory(data)
  const title = t(entered || !data.count ? 'events.spend.title' : 'events.spend.preview')
  const target =
    data.mode === 'PAYMENT' ? 'events.spend.each' : data.count ? 'events.spend.needed' : 'events.spend.first'
  const weighted = data.purchases.some((kind) => (data.weights?.[kind] ?? 100) !== 100)
  const factor = (kind: SpendProgress['purchases'][number]) => data.weights?.[kind] ?? 100
  const purchases = data.purchases
    .map((kind) => t(`events.spend.${kind}`) + (weighted ? ' ×' + format.format(factor(kind) / 100) : ''))
    .join(' · ')
  const needed = data.next ?? 0
  return (
    <section className="space-y-3 text-sm [overflow-wrap:anywhere]" data-testid="contest-tickets" aria-label={title}>
      <div className="relative flex overflow-hidden rounded-[var(--radius-item)] bg-(--brand-primary) text-(--brand-primary-fg)">
        <div className="min-w-0 flex-1 p-3.5">
          <p className="flex items-center gap-2 font-medium">
            <Ticket className="size-5 shrink-0" aria-hidden />
            {title}
          </p>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-2 tabular-nums">
            <div className="relative" aria-live="polite" aria-label={title} aria-atomic="true">
              <motion.strong
                key={data.count}
                initial={last.delta && !reduced ? { opacity: 0.25, y: last.delta > 0 ? 8 : -5 } : false}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: reduced ? 0 : 0.3 }}
                className="text-4xl font-bold tracking-tight tabular-nums"
              >
                {data.count}
              </motion.strong>
            </div>
            {max !== null && <span className="font-medium">{t('events.spend.cap', { max: format.format(max) })}</span>}
          </div>
        </div>
        <div
          aria-hidden
          className="relative flex w-16 shrink-0 items-center justify-center border-l border-dashed border-current/40"
        >
          <span className="absolute -left-2 -top-2 size-4 rounded-full bg-(--color-surface-high)" />
          <span
            className="h-14 w-9 opacity-80"
            style={{
              background:
                'repeating-linear-gradient(90deg,currentColor 0 1px,transparent 1px 3px,currentColor 3px 6px,transparent 6px 8px)',
            }}
          />
          <span className="absolute -bottom-2 -left-2 size-4 rounded-full bg-(--color-surface-high)" />
          {last.delta !== 0 && !reduced && (
            <motion.span
              key={'change' + data.count}
              className="absolute inset-x-0 inset-y-2 grid place-items-center bg-(--brand-primary) font-bold tabular-nums"
              initial={{ opacity: 0 }}
              animate={{ opacity: [0, 1, 1, 0] }}
              transition={{ duration: 2, times: [0, 0.12, 0.8, 1] }}
            >
              {last.delta > 0 ? '+' : '−'}
              {Math.abs(last.delta)}
            </motion.span>
          )}
        </div>
      </div>
      <div className="space-y-2">
        {ended || data.next === null ? (
          <p className="theme-title flex items-center gap-2 font-medium">
            {!ended && <CircleCheck className="size-4 shrink-0 text-(--brand-ink)" aria-hidden />}
            {t(ended ? 'events.spend.ended' : 'events.spend.max')}
          </p>
        ) : (
          <>
            <p className="theme-title flex flex-wrap items-baseline justify-between gap-x-2 font-medium">
              <span>
                {t(weighted ? (data.mode === 'TOTAL' ? 'events.spend.weighted' : 'events.spend.weightedEach') : target)}
              </span>
              <b className="text-(--brand-ink-text) tabular-nums">{money(data.next)}</b>
            </p>
            {data.mode === 'TOTAL' && (
              <div className="h-1.5 overflow-hidden rounded-full bg-(--color-border-soft)" aria-hidden>
                <motion.div
                  className="h-full origin-left rounded-full bg-(--brand-ink)"
                  initial={false}
                  animate={{ scaleX: data.progress / 100 }}
                  transition={{ duration: reduced ? 0 : 0.35 }}
                />
              </div>
            )}
            {weighted ? (
              <div className="space-y-1">
                <p className="theme-muted text-xs">{t('events.spend.ways')}</p>
                <dl className="theme-muted space-y-1">
                  {data.purchases.map((kind) => (
                    <div className="flex items-baseline justify-between gap-2" key={kind}>
                      <dt>
                        {t(`events.spend.${kind}`)} ×{format.format(factor(kind) / 100)}
                      </dt>
                      <dd className="theme-title text-right tabular-nums">{money(Math.ceil((needed * 100) / factor(kind)))}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ) : !data.count && data.purchases.length === 1 ? (
              <p>{t(`events.spend.action.${data.purchases[0]}`)}</p>
            ) : (
              <>
                {!data.count && <p>{t('events.spend.zero')}</p>}
                <p className="theme-muted">
                  <span className="sr-only">{t('events.spend.eligible')} </span>
                  {purchases}
                </p>
              </>
            )}
          </>
        )}
        {data.unpriced && (
          <p className="flex items-start gap-2">
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            {t('events.spend.missing')}
          </p>
        )}
      </div>
      <div>
        <TicketDetails group={group} icon={ListChecks} label={t('events.spend.rules')}>
          <p>{t(data.mode === 'TOTAL' ? 'events.spend.totalHint' : 'events.spend.eachHint')}</p>
          {weighted && <p>{t('events.spend.weightHint')}</p>}
          {(ended || data.next === null) && <p>{purchases}</p>}
          <dl className="space-y-2">
            {data.tiers.map((tier) => (
              <div key={tier.from} className="flex flex-wrap justify-between gap-x-2">
                <dt className="theme-muted">{t('events.spend.tier', { from: tier.from })}</dt>
                <dd className="theme-title font-medium">{t('events.spend.unit', { sum: money(tier.priceMinor) })}</dd>
              </div>
            ))}
            {data.entry > 0 && (
              <div className="flex justify-between gap-2">
                <dt>{t('events.spend.entry')}</dt>
                <dd>+1</dd>
              </div>
            )}
            {bonus > 0 && (
              <div className="flex justify-between gap-2">
                <dt>{t('events.spend.perFriend')}</dt>
                <dd>+{bonus}</dd>
              </div>
            )}
          </dl>
          <p className="theme-muted">
            {t('events.spend.refundHint')} {t('events.spend.rateHint')}
          </p>
          <p>{t('events.spend.limitHint')}</p>
        </TicketDetails>
        <TicketDetails group={group} icon={ReceiptText} label={t('events.spend.log')}>
          <p className="theme-title flex flex-wrap justify-between gap-x-2 font-medium">
            <span>{t('events.spend.balance')}</span>
            <span>{money(data.total)}</span>
          </p>
          {(data.entry > 0 || data.referrals > 0) && (
            <dl className="theme-muted space-y-1">
              {data.entry > 0 && (
                <div className="flex justify-between">
                  <dt>{t('events.spend.entry')}</dt>
                  <dd>+1</dd>
                </div>
              )}
              <div className="flex justify-between">
                <dt>{t('events.spend.payments')}</dt>
                <dd>+{data.spend}</dd>
              </div>
              {data.referrals > 0 && (
                <div className="flex justify-between">
                  <dt>{t('events.spend.friends')}</dt>
                  <dd>+{data.referrals}</dd>
                </div>
              )}
            </dl>
          )}
          {rows.length === 0 && <p className="theme-muted">{t('events.spend.empty')}</p>}
          {rows.length >= 30 && <p className="theme-muted">{t('events.spend.recent')}</p>}
          <ul className="max-h-64 space-y-2 overflow-auto">
            {rows.map((row, i) => (
              <li className="border-t border-[var(--color-border-soft)] pt-2" key={row.at + i}>
                <div className="flex flex-wrap justify-between gap-1">
                  <span className="theme-muted">{formatDateTime(new Date(row.at))}</span>
                  <b>{row.range}</b>
                </div>
                <div>
                  {!row.unpriced && row.kind && row.base && factor(row.kind) !== 100 && (
                    <span className="theme-muted block">
                      {t(`events.spend.${row.kind}`)} ·{' '}
                      {t('events.spend.applyWeight', {
                        sum: money(row.base),
                        factor: format.format(factor(row.kind) / 100),
                      })}
                    </span>
                  )}
                  {row.unpriced ? t('events.spend.noRate') : money(row.amount)}
                  {row.returned !== '0' && (
                    <span className="theme-muted block">{t('events.spend.held', { sum: money(row.returned) })}</span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </TicketDetails>
      </div>
    </section>
  )
}
