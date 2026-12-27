import { useSupportStream } from '@/lib/support-connection'
import { ReadFailure } from '@/components/ui/load-error-card'
import { isReadDenied } from '@/lib/read-failure'
import { useState, useRef, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { motion } from 'motion/react'
import { ArrowLeft, Send, Plus, MessageSquare, Loader2, Paperclip, FileX } from 'lucide-react'
import {
  getTickets,
  getNotifications,
  getTicket,
  createTicket,
  replyToTicket,
  attachToTicket,
  supportAttachmentUrl,
} from '@/lib/api-client'
import { AttachGuestConversation } from './attach-guest-conversation'
import { useMediaViewer } from '@/features/media-viewer/use-media-viewer'
import { collectViewableAttachments, indexOfAttachment } from '@/features/media-viewer/support-attachments'
import type { SupportAttachmentMeta } from '@/lib/api-client'
import { BackButton } from '@/components/ui/back-button'
import { supportUnreadByTicket } from '@/lib/support-unread'
import type { NotificationsResponse } from '@/types/api'
import { LinkifiedText } from '@/components/linkified-text'
import { useBranding } from '@/lib/branding-provider'
import { cn, getActiveLocale } from '@/lib/utils'
import { toast } from 'sonner'

function formatTime(dateStr: string) {
  const d = new Date(dateStr)
  const now = new Date()
  const isToday = d.toDateString() === now.toDateString()
  // Every timestamp in the ticket list and in the message thread. Pinned to
  // Russian inside a screen whose every other word follows the language.
  const locale = getActiveLocale()
  if (isToday) return d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
  return d.toLocaleDateString(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/**
 * Renders one support-message attachment: an inline image preview that opens
 * the full-screen viewer, or a download chip with filename + size for
 * everything else. The binary streams from the same-origin permissioned
 * endpoint (session cookie sent automatically).
 *
 * The preview used to be an `<a target="_blank">`. Inside the Telegram mini
 * app that is the pattern `openExternalUrl` exists to avoid — a new tab from a
 * sandboxed webview is unreliable, and the destination here is a session-bound
 * endpoint the external browser may not be able to fetch at all. Tapping a
 * screenshot in a ticket now stays inside the app, where it always works.
 */
function SupportAttachmentView({
  ticketId,
  attachment,
  isUser,
  onOpen,
}: {
  ticketId: string
  attachment: SupportAttachmentMeta
  isUser: boolean
  onOpen: (() => void) | null
}) {
  const { t } = useTranslation()
  const url = supportAttachmentUrl(ticketId, attachment.id)

  // The bytes were reclaimed by an operator; the record was not. A link here
  // would 404, and a chip that simply vanished from the thread would read as
  // a bug — so say what happened, and keep the name it happened to.
  if (attachment.purgedAt) {
    return (
      <div
        className={cn(
          'flex items-center gap-2 rounded-xl px-3 py-2 text-xs',
          isUser
            ? 'bg-black/15 text-inherit opacity-70'
            : 'theme-surface text-[color:var(--brand-muted-foreground)]',
        )}
      >
        <FileX className="h-4 w-4 shrink-0" />
        <span className="truncate">{attachment.filename}</span>
        <span className="shrink-0 opacity-70">{t('support.attachmentRemoved')}</span>
      </div>
    )
  }

  if (onOpen) {
    return (
      // `h-64` on the button, not `max-h-64` on the image: a screenshot has no
      // dimensions the thread knows before it loads, so the bubble was 0 tall
      // and then jumped to 256, shoving every message below it down while the
      // reader was looking at them. The strip is now the same height whatever
      // arrives, and the image is contained inside it.
      <button type="button" onClick={onOpen} className="block h-64 overflow-hidden rounded-xl">
        <img
          src={url}
          alt={attachment.filename}
          loading="lazy"
          // `contain`, not `cover`. Cropping the one preview a person gets of
          // their own screenshot hid exactly the corner they were pointing at.
          className="h-full w-auto max-w-full cursor-zoom-in rounded-xl object-contain"
        />
      </button>
    )
  }
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        'flex items-center gap-2 rounded-xl px-3 py-2 text-xs',
        isUser
          ? 'bg-black/15 text-inherit'
          : 'theme-surface text-[color:var(--brand-foreground)]',
      )}
    >
      <Paperclip className="h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1 truncate">{attachment.filename}</span>
      <span className="shrink-0 opacity-60">{formatBytes(attachment.sizeBytes)}</span>
    </a>
  )
}

function TicketList({ onSelect, onCreate }: { onSelect: (id: string) => void; onCreate: () => void }) {
  const { t } = useTranslation()
  const { supportUsername } = useBranding()
  // Only keep the list observer while the list is visible. Chat has its
  // own read / acknowledgement cycle and invalidates this cache on return.
  const live = useSupportStream()
  const list = useQuery({
    queryKey: ['tickets'],
    queryFn: getTickets,
    refetchOnWindowFocus: 'always',
    refetchInterval: live ? 45_000 : 10_000,
    refetchOnMount: 'always',
  })
  const tickets = isReadDenied(list.error) ? [] : list.data ?? []
  const { data: feed, error: feedError } = useQuery({
    queryKey: ['notifications'],
    queryFn: ({ signal }) => getNotifications(1, 20, { signal }),
    // An empty ticket history has no unread replies. The list continues to
    // poll, so an operator opening the first ticket wakes the badge at once.
    enabled: !isReadDenied(list.error) && list.data?.length !== 0,
    staleTime: 0,
    refetchOnWindowFocus: 'always',
    refetchInterval: live ? 45_000 : 10_000,
    refetchOnMount: 'always',
  })
  const unread = supportUnreadByTicket(isReadDenied(feedError) || isReadDenied(list.error) ? undefined : feed)
  const ordered = [...tickets].sort((a, b) => Number(unread.has(b.id)) - Number(unread.has(a.id)))
  // The history endpoint returns the most recent 50 tickets. Keep older
  // unread threads reachable without opening (and marking read) every chat.
  const listed = new Set(tickets.map(ticket => ticket.id))
  const older = list.isLoading ? [] : [...unread].filter(([id]) => !listed.has(id) && /^[\w-]+$/.test(id))

  function openTelegramSupport() {
    if (!supportUsername) return
    const url = `https://t.me/${supportUsername}?text=${encodeURIComponent(t('support.contactPrefill'))}`
    const tg = (window as unknown as { Telegram?: { WebApp?: { openTelegramLink?: (u: string) => void } } }).Telegram
    if (tg?.WebApp?.openTelegramLink) tg.WebApp.openTelegramLink(url)
    else window.open(url, '_blank', 'noopener,noreferrer')
  }

  return (
    <div className="pb-8">
      <div className="flex items-center justify-between px-5 py-5">
        <div className="flex items-center gap-3">
          <BackButton fallback="/settings" label={t('support.title')} />
          <h1 className="text-lg font-semibold">{t('support.title')}</h1>
        </div>
        <div className="flex items-center gap-2">
          {/* No separate AI chat beside the tickets any more (16.10.2026):
              the assistant answers in the tickets themselves, as support. The
              Telegram button follows the operator's switch — the cabinet's BFF
              withholds the handle when it is off. */}
          {supportUsername && (
            <button
              type="button"
              onClick={openTelegramSupport}
              aria-label={t('support.contactTelegram')}
              title={t('support.contactTelegram')}
              className="flex h-9 w-9 items-center justify-center rounded-full glass-icon-btn"
            >
              <Send className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            aria-label={t('support.newTicket')}
            onClick={onCreate}
            className="flex items-center gap-1.5 rounded-full bg-(--brand-primary) px-4 py-2 text-sm font-medium text-(--brand-primary-fg) active:scale-95 transition-transform"
          >
            <Plus className="h-4 w-4" />
            <span className="hidden sm:inline">{t('support.newTicket')}</span>
          </button>
        </div>
      </div>

      {/* The conversation this browser started before signing in is not in the
          ticket list until it is claimed. */}
      <AttachGuestConversation />

      {list.isError && (
        <ReadFailure className="mx-5 mb-3" hasData={tickets.length > 0} pending={list.isFetching} onRetry={() => void list.refetch()} />
      )}
      {list.isLoading && <div role="status" className="flex h-40 items-center justify-center">
        <Loader2 className="h-8 w-8 motion-safe:animate-spin text-(--brand-ink)" />
      </div>}
      {older.map(([id, count]) => (
        <div key={id} className="mb-2 px-5">
          <button type="button" onClick={() => onSelect(id)}
            className="glass-card w-full p-4 text-left text-sm font-semibold text-(--brand-ink-text)">
            {t('support.olderTicket', { id: id.slice(-8) })} · {t('dashboard.unread', { count })}
          </button>
        </div>
      ))}
      {!list.isError && !list.isLoading && tickets.length === 0 && older.length === 0 ? (
        <div className="flex flex-col items-center gap-4 px-5 py-16 text-center">
          <div className="theme-skeleton flex h-16 w-16 items-center justify-center rounded-2xl">
            <MessageSquare className="h-8 w-8 text-[color:var(--brand-muted-foreground)]" />
          </div>
          <p className="text-sm text-[color:var(--brand-muted-foreground)]">{t('support.emptyTitle')}</p>
          <p className="text-xs text-[color:var(--brand-muted-foreground)]">
            {t('support.emptyHint')}
          </p>
        </div>
      ) : (
        <div className="px-5 space-y-2">
          {ordered.map((ticket) => (
            <button
              key={ticket.id}
              onClick={() => onSelect(ticket.id)}
              className="w-full glass-card p-4 text-left active:scale-[0.98] transition-transform"
            >
              <div className="flex items-start justify-between gap-2">
                <p className={cn('text-sm truncate flex-1', unread.has(ticket.id) ? 'font-bold' : 'font-medium')}>{ticket.subject}</p>
                <span className={cn(
                  'shrink-0 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase',
                  ticket.status === 'open' ? 'bg-emerald-500/20 text-emerald-400' :
                  ticket.status === 'waiting_reply' ? 'bg-(--brand-primary) text-(--brand-primary-fg)' :
                  'bg-zinc-700 text-zinc-400'
                )}>
                  {ticket.status === 'waiting_reply' && (
                    <span className="h-1.5 w-1.5 rounded-full bg-current animate-pulse" />
                  )}
                  {ticket.status === 'open' ? t('support.statusOpen') : ticket.status === 'waiting_reply' ? t('support.statusWaitingShort') : t('support.statusClosed')}
                </span>
              </div>
              {ticket.messages?.[0] && (
                <p className="mt-1.5 truncate text-xs text-[color:var(--brand-muted-foreground)]">{ticket.messages[0].content}</p>
              )}
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[10px] text-[color:var(--brand-muted-foreground)]">{formatTime(ticket.updatedAt)}</span>
                {unread.has(ticket.id) && (
                  <span data-ticket-unread={ticket.id} className="rounded-[var(--radius-pill)] bg-(--brand-primary) px-2 py-1 text-[11px] font-semibold text-(--brand-primary-fg)">
                    {t('dashboard.unread', { count: unread.get(ticket.id) })}
                  </span>
                )}
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function TicketChat({
  ticketId,
  onBack,
  onCreateNew,
}: {
  ticketId: string
  onBack: () => void
  /** A closed conversation has nowhere to go but a new one. */
  onCreateNew: () => void
}) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [text, setText] = useState('')
  const scrollRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const live = useSupportStream()
  const chat = useQuery({
    queryKey: ['ticket', ticketId],
    queryFn: () => getTicket(ticketId),
    refetchOnWindowFocus: 'always',
    refetchOnMount: 'always',
    refetchInterval: live ? 20_000 : 5000,
  })

  const { isLoading, dataUpdatedAt, isFetchedAfterMount, isSuccess } = chat
  const ticket = isReadDenied(chat.error) ? undefined : chat.data

  const replyMutation = useMutation({
    mutationFn: (content: string) => replyToTicket(ticketId, content),
    onSuccess: () => {
      setText('')
      queryClient.invalidateQueries({ queryKey: ['ticket', ticketId] })
    },
    onError: () => toast.error(t('support.sendError')),
  })

  /**
   * Attaching a file.
   *
   * The whole point of this control: an operator asks for a receipt or a
   * screenshot and, until now, the customer had nothing to press — they could
   * open the operator's files and send none of their own. The caption is
   * whatever is already typed in the box, so "here it is" and the picture
   * arrive as one message rather than two.
   */
  const attachMutation = useMutation({
    mutationFn: async (file: File) => {
      const dataBase64 = await readAsBase64(file)
      return attachToTicket(ticketId, {
        filename: file.name,
        mimeType: file.type,
        dataBase64,
        content: text.trim() || undefined,
      })
    },
    onSuccess: () => {
      setText('')
      queryClient.invalidateQueries({ queryKey: ['ticket', ticketId] })
    },
    onError: (err: unknown) => {
      // The two refusals a person can act on. Anything else is ours, not
      // theirs, and gets the generic line.
      const status = (err as { response?: { status?: number } })?.response?.status
      toast.error(
        status === 413
          ? t('support.attachTooLarge')
          : status === 415
            ? t('support.attachUnsupported')
            : t('support.attachFailed'),
      )
    },
  })

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [ticket?.messages])

  // A cached chat isn't an acknowledgement. Rezeis marks only this ticket
  // read on GET, including replies that arrive while the chat stays open.
  const acknowledged = useRef<string | null>(null)
  useEffect(() => {
    if (!ticket?.id || !isFetchedAfterMount || !isSuccess) return
    const feed = queryClient.getQueryData<NotificationsResponse>(['notifications'])
    if (acknowledged.current === ticket.id && !supportUnreadByTicket(feed).has(ticket.id)) return
    acknowledged.current = ticket.id
    void queryClient.invalidateQueries({ queryKey: ['notifications'] })
    void queryClient.invalidateQueries({ queryKey: ['tickets'] })
  }, [ticket?.id, dataUpdatedAt, isFetchedAfterMount, isSuccess, queryClient])

  // Thread-wide, so paging reaches a screenshot that arrived in a later reply.
  //
  // ABOVE the early returns, both of them. Placed after the loading branch this
  // is a conditional hook: the spinner render has fewer hooks than the render
  // that follows it, React throws "Rendered more hooks than during the previous
  // render", and the root error boundary takes the WHOLE cabinet down on the
  // way to opening a ticket. `web/` has no eslint, so `rules-of-hooks` never
  // ran here and neither types nor tests could see it.
  const viewable = collectViewableAttachments(ticket?.messages, (att) =>
    supportAttachmentUrl(ticketId, att.id),
  )
  const viewer = useMediaViewer(viewable)

  if (isLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-(--brand-ink)" />
      </div>
    )
  }

  if (!ticket) {
    return <div className="space-y-4 p-5">
      <button type="button" className="flex items-center gap-2 text-sm" onClick={onBack}>
        <ArrowLeft aria-hidden className="size-4" />{t('common.back')}
      </button>
      <ReadFailure pending={chat.isFetching} onRetry={() => void chat.refetch()} />
    </div>
  }

  return (
    <div className="flex flex-col h-full">
      {viewer.element}
      {/* Header */}
      <div className="flex items-center gap-3 border-b border-[color:var(--color-border-soft)] px-5 py-4">
        <button onClick={onBack} aria-label={t('common.back')} className="flex h-9 w-9 items-center justify-center rounded-full glass-icon-btn">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div className="flex-1 min-w-0">
          <p className="font-medium text-sm truncate">{ticket.subject}</p>
          <p className="text-[10px] uppercase text-[color:var(--brand-muted-foreground)]">
            {ticket.status === 'open' ? `🟢 ${t('support.statusOpen')}` : ticket.status === 'waiting_reply' ? `💬 ${t('support.chatStatusWaiting')}` : `⚫ ${t('support.statusClosed')}`}
          </p>
        </div>
      </div>

      {chat.isError && <ReadFailure className="mx-5 mt-3" hasData pending={chat.isFetching} onRetry={() => void chat.refetch()} />}
      {/* Messages */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
        {ticket.messages.map((msg) => {
          const isUser = msg.authorType === 'user'
          return (
            <motion.div
              key={msg.id}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              className={cn('flex', isUser ? 'justify-end' : 'justify-start')}
            >
              <div className={cn(
                'max-w-[80%] rounded-2xl px-4 py-2.5',
                isUser
                  ? 'bg-(--brand-primary)/90 text-(--brand-primary-fg) rounded-br-sm'
                  : 'bg-[color:var(--color-surface-high)] text-[color:var(--brand-foreground)] rounded-bl-sm'
              )}>
                {/*
                  Who is speaking, on every bubble that is not the reader's
                  own. Position alone carried it while support could only
                  ever REPLY — the client's own words were always first, so
                  the left column needed no name. An operator can now open
                  the conversation, and then the very first thing on screen
                  is an unattributed bubble about something the reader never
                  asked about.
                */}
                {!isUser && (
                  <p className={cn(
                    'mb-1 text-[10px] font-medium uppercase tracking-wide',
                    'text-[color:var(--brand-muted-foreground)]',
                  )}>
                    {msg.authorType === 'system'
                      ? t('support.chatAuthorSystem')
                      : t('support.chatAuthorSupport')}
                  </p>
                )}
                {msg.content && (
                  <p className="text-sm whitespace-pre-wrap break-words"><LinkifiedText text={msg.content} /></p>
                )}
                {msg.attachments && msg.attachments.length > 0 && (
                  <div className={cn('space-y-2', msg.content ? 'mt-2' : '')}>
                    {msg.attachments.map((att) => {
                      const at = indexOfAttachment(viewable, att.id)
                      return (
                      <SupportAttachmentView
                        key={att.id}
                        ticketId={ticketId}
                        attachment={att}
                        isUser={isUser}
                        onOpen={at >= 0 ? () => viewer.open(at) : null}
                      />
                      )
                    })}
                  </div>
                )}
                <p className={cn('mt-1 text-[10px]', isUser ? 'opacity-50' : 'text-[color:var(--brand-muted-foreground)]')}>
                  {formatTime(msg.createdAt)}
                </p>
              </div>
            </motion.div>
          )
        })}
        {/* Support is writing the answer to the client's last message — the AI
            assistant leads this thread (panel 0.9.7.76+). An older panel sends
            no flag and nothing shows. Gone with the next poll that brings the
            reply. */}
        {ticket.replyPending === true && ticket.status !== 'closed' && (
          <div className="flex justify-start" data-testid="support-typing">
            <div className="flex items-center gap-2 rounded-2xl rounded-bl-sm bg-[color:var(--color-surface-high)] px-4 py-2.5 text-sm text-[color:var(--brand-muted-foreground)]">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              {t('support.typing')}
            </div>
          </div>
        )}
      </div>

      {/* Input */}
      {ticket.status !== 'closed' && (
        <div className="border-t border-[color:var(--color-border-soft)] px-5 py-4">
          <div className="flex gap-2">
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={t('support.messagePlaceholder')}
              className="glass-input flex-1 rounded-full px-4 py-3 text-sm"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && text.trim()) {
                  e.preventDefault()
                  replyMutation.mutate(text.trim())
                }
              }}
            />
            {/*
              A real button, not a `<label>` wrapping the input. A label is not
              focusable, the input beside it is `display:none` and so is not
              either — so Tab went straight from the message field to Send, and
              a screen reader announced nothing at all. `aria-label` needs a
              role to hang on, and a label has none. Same shape the panel uses
              for its own file pickers.
            */}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={attachMutation.isPending}
              aria-label={t('support.attachAria')}
              className={cn(
                'flex h-11 w-11 shrink-0 items-center justify-center rounded-full',
                'glass-icon-btn text-[color:var(--brand-muted-foreground)]',
                attachMutation.isPending && 'opacity-50',
              )}
            >
              {attachMutation.isPending ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <Paperclip className="h-5 w-5" />
              )}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              accept="image/png,image/jpeg,image/webp,image/gif,application/pdf,video/mp4,video/quicktime,video/webm"
              onChange={(e) => {
                const file = e.target.files?.[0]
                // Cleared before the upload starts: the same file picked
                // twice in a row fires no change event otherwise, and the
                // second attempt after a failure would do nothing.
                e.target.value = ''
                if (file) attachMutation.mutate(file)
              }}
            />
            <button
              onClick={() => text.trim() && replyMutation.mutate(text.trim())}
              disabled={!text.trim() || replyMutation.isPending}
              className="flex h-11 w-11 items-center justify-center rounded-full bg-(--brand-primary) text-(--brand-primary-fg) disabled:opacity-50 active:scale-95 transition-transform"
            >
              {replyMutation.isPending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}
            </button>
          </div>
        </div>
      )}

      {/* A CLOSED conversation used to be a dead end: the reply box is hidden
          for it, and nothing else was offered — the customer could read the
          thread and had no way to act on it. The panel keeps CLOSED closed on a
          message (`support-tickets.service.ts`: «CLOSED never moves on a
          message»), so a reply from here would be filed into an archive, and
          reopening is an operator action. The honest offer is the one the guest
          chat already makes: start a new conversation. */}
      {ticket.status === 'closed' && (
        <div className="border-t border-[color:var(--color-border-soft)] px-5 py-4 text-center" data-testid="support-closed-hint">
          <p className="text-xs text-[color:var(--brand-muted-foreground)]">{t('support.closedHint')}</p>
          <button
            type="button"
            onClick={onCreateNew}
            className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-(--brand-primary) px-4 py-2 text-xs font-semibold text-(--brand-primary-fg) active:scale-95 transition-transform"
          >
            <Plus className="h-3.5 w-3.5" />
            {t('support.closedNewTicket')}
          </button>
        </div>
      )}
    </div>
  )
}

function CreateTicketForm({ onBack, onCreated }: { onBack: () => void; onCreated: (id: string) => void }) {
  const { t } = useTranslation()
  const [subject, setSubject] = useState('')
  const [message, setMessage] = useState('')

  const mutation = useMutation({
    mutationFn: () => createTicket(subject.trim(), message.trim()),
    onSuccess: (ticket) => {
      toast.success(t('support.ticketCreated'))
      onCreated(ticket.id)
    },
    onError: () => toast.error(t('support.createError')),
  })

  return (
    <div className="pb-8">
      <div className="flex items-center gap-3 px-5 py-5">
        <button type="button" onClick={onBack} aria-label={t('common.back')} className="flex h-9 w-9 items-center justify-center rounded-full glass-icon-btn">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <h1 className="text-lg font-semibold">{t('support.newTicketTitle')}</h1>
      </div>

      <div className="px-5 space-y-4">
        <div className="space-y-1.5">
          <label className="text-xs uppercase tracking-wide text-[color:var(--brand-muted-foreground)]">{t('support.subjectLabel')}</label>
          <input
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder={t('support.subjectPlaceholder')}
            className="glass-input w-full rounded-xl px-4 py-3 text-sm"
            maxLength={200}
          />
        </div>
        <div className="space-y-1.5">
          <label className="text-xs uppercase tracking-wide text-[color:var(--brand-muted-foreground)]">{t('support.messageLabel')}</label>
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder={t('support.messagePlaceholderLong')}
            rows={5}
            className="glass-input w-full resize-none rounded-xl px-4 py-3 text-sm"
          />
        </div>
        <button
          onClick={() => mutation.mutate()}
          disabled={!subject.trim() || !message.trim() || mutation.isPending}
          className="w-full rounded-full bg-(--brand-primary) py-3.5 text-sm font-semibold text-(--brand-primary-fg) disabled:opacity-50 active:scale-[0.98] transition-transform"
        >
          {mutation.isPending ? t('support.sending') : t('support.send')}
        </button>
      </div>
    </div>
  )
}

export default function SupportPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [selectedTicketId, setSelectedTicketId] = useState(() => searchParams.get('ticket'))
  const [view, setView] = useState<'list' | 'chat' | 'create'>(selectedTicketId ? 'chat' : 'list')

  // Deep-link: the bot "Открыть обращение" notification button opens
  // `/support?ticket=<id>` (mini-app or web). Jump straight into that ticket so
  // the user sees the reply that prompted the notification, then strip the
  // param so a refresh / back doesn't re-trigger it.
  const ticketId = searchParams.get('ticket')
  if (ticketId && (ticketId !== selectedTicketId || view !== 'chat')) {
    setSelectedTicketId(ticketId)
    setView('chat')
  }
  useEffect(() => {
    if (!ticketId) return
    const next = new URLSearchParams(searchParams)
    next.delete('ticket')
    setSearchParams(next, { replace: true })
  }, [ticketId, searchParams, setSearchParams])

  if (view === 'create') {
    return (
      <CreateTicketForm
        onBack={() => setView('list')}
        onCreated={(id) => { setSelectedTicketId(id); setView('chat') }}
      />
    )
  }

  if (view === 'chat' && selectedTicketId) {
    return (
      <TicketChat
        key={selectedTicketId}
        ticketId={selectedTicketId}
        onBack={() => { setSelectedTicketId(null); setView('list') }}
        onCreateNew={() => { setSelectedTicketId(null); setView('create') }}
      />
    )
  }

  return (
    <div className="flex flex-col h-full">
      <TicketList
        onSelect={(id) => { setSelectedTicketId(id); setView('chat') }}
        onCreate={() => setView('create')}
      />
    </div>
  )
}

/**
 * Read a picked file as bare base64.
 *
 * `readAsDataURL` gives `data:<mime>;base64,<payload>` and the server wants
 * the payload alone — it sniffs the real type out of the bytes and treats the
 * declared one as advisory, so shipping the prefix would just corrupt the
 * first bytes it looks at.
 */
function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error ?? new Error('read failed'))
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : ''
      const comma = result.indexOf(',')
      resolve(comma >= 0 ? result.slice(comma + 1) : result)
    }
    reader.readAsDataURL(file)
  })
}
