/**
 * NotificationsFeedPage
 * ─────────────────────
 * Feed of received notifications (cabinet feed / UserNotificationEvent).
 * Reached from the Notifications hub or the dashboard bell. Each row shows the
 * title + first sentence; tapping a broadcast opens a full-content modal, while
 * actionable types (expiry → renew, referral → referral cabinet) route to the
 * relevant page. A `?n=<id>` deep-link (bell / push) auto-opens that item.
 */

import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { initialHistoryPage, nextHistoryPage, historyMotion, uniqueRows } from "@/lib/history-page";
import { ReadFailure } from "@/components/ui/load-error-card";
import { isReadDenied } from "@/lib/read-failure";
import { useTranslation } from "react-i18next";
import { motion, useReducedMotion } from "motion/react";
import { Bell, CheckCheck, Image as ImageIcon, PlayCircle } from "lucide-react";

import {
  getNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "@/lib/api-client";
import { presentNotification } from "@/lib/notification-presenter";
import { nextNotificationsPage } from "@/lib/notifications-paging";
import { resolveNotificationTarget, supportTicketPath } from "@/lib/notification-target";
import { StadiumButton } from "@/components/ui/stadium-button";
import { BackButton } from "@/components/ui/back-button";
import { EmojiText } from "@/components/ui/emoji-text";
import { NotificationModal } from "./components/notification-modal";
import { cn, formatDateTime } from "@/lib/utils";
import type { PresentedNotification } from "@/types/api";

/** First sentence (or first line) of a body, for the compact feed preview. */
function firstSentence(body: string): string {
  const trimmed = body.trim();
  if (trimmed.length === 0) return "";
  const match = trimmed.match(/^.*?[.!?](\s|$)/);
  const sentence = (match ? match[0] : trimmed).trim();
  return sentence.length < trimmed.length ? sentence : trimmed;
}

/** One page of the inbox; the panel clamps anything larger. */
const NOTIFICATIONS_PAGE_SIZE = 20;

export default function NotificationsFeedPage({ embedded = false }: { embedded?: boolean } = {}) {
  const reduced = useReducedMotion();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [openId, setOpenId] = useState<string | null>(null);

  // PAGED. This screen used to ask for one page and stop: `take: 50` on the
  // panel with nothing saying more existed, so the fifty-first notification
  // was unreachable. Its own query key, because the infinite cache shape
  // (`{ pages }`) must not be written under the key the bell and the settings
  // row read as `{ notifications }` — invalidation still reaches both, since
  // `["notifications"]` is a prefix.
  const history = useInfiniteQuery({
    queryKey: ["notifications", "feed"],
    queryFn: ({ pageParam, signal }) =>
      getNotifications(pageParam.page, NOTIFICATIONS_PAGE_SIZE, { signal, ...(pageParam.cursor ? { cursor: pageParam.cursor } : {}) }),
    initialPageParam: initialHistoryPage,
    getNextPageParam: (lastPage, allPages) => {
      const rowsLoaded = allPages.reduce((sum, page) => sum + page.notifications.length, 0);
      return nextHistoryPage(lastPage.nextCursor, allPages.length,
        nextNotificationsPage(lastPage, allPages.length, rowsLoaded, NOTIFICATIONS_PAGE_SIZE));
    },
  });

  const { data, isLoading, isFetchingNextPage, hasNextPage, fetchNextPage } = history;
  const denied = isReadDenied(history.error);
  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["notifications"] });
  };

  const markAll = useMutation({
    mutationFn: markAllNotificationsRead,
    onSuccess: invalidate,
  });
  const markOne = useMutation({
    mutationFn: (id: string) => markNotificationRead(id),
    onSuccess: invalidate,
  });

  const rows = denied ? [] : uniqueRows(data?.pages.flatMap((page) => page.notifications) ?? []);
  const items = rows.map((n) => presentNotification(n, t));
  const unreadCount = items.filter((n) => !n.isRead).length;
  const selected: PresentedNotification | null =
    openId !== null ? (items.find((n) => n.id === openId) ?? null) : null;

  function openNotification(n: PresentedNotification): void {
    // A ticket read is acknowledged by the panel when its thread loads.
    const payload = rows.find((row) => row.id === n.id)?.payload ?? null;
    const target = resolveNotificationTarget(n.type, payload);
    if (!n.isRead && !supportTicketPath(n.type, payload)) {
      markOne.mutate(n.id);
    }
    if (target.kind === "route") {
      navigate(target.path);
      return;
    }
    setOpenId(n.id);
  }

  // Deep-link: `?n=<id>` (from the dashboard bell or a push click) auto-opens
  // that notification's modal and marks it read. Cleared once consumed so a
  // back-nav / refresh doesn't re-open it.
  const deepLinkId = searchParams.get("n");
  const hit = deepLinkId ? items.find(n => n.id === deepLinkId) : undefined;
  const path = hit ? supportTicketPath(hit.type, rows.find(row => row.id === hit.id)?.payload) : null;
  const [handledId, setHandledId] = useState<string | null>(null);
  if (handledId !== (hit?.id ?? null)) {
    setHandledId(hit?.id ?? null);
    if (hit && !path) setOpenId(hit.id);
  }
  const consumed = useRef<string | null>(null);
  const markRead = markOne.mutate;
  useEffect(() => {
    if (!deepLinkId) {
      consumed.current = null;
      return;
    }
    if (!hit || consumed.current === hit.id) return;
    consumed.current = hit.id;
    if (path) {
      navigate(path, { replace: true });
      return;
    }
    if (!hit.isRead) markRead(hit.id);
    const next = new URLSearchParams(searchParams);
    next.delete("n");
    setSearchParams(next, { replace: true });
  }, [deepLinkId, hit, path, markRead, navigate, searchParams, setSearchParams]);

  return (
    <div className="min-h-full pb-6">
      {!embedded && <div className="flex items-center gap-3 px-5 pt-6 pb-4">
        <BackButton fallback="/settings/notifications" label={t("common.back")} />
        <h1 className="text-lg font-semibold">{t("notifications.feedTitle")}</h1>
      </div>}

      {unreadCount > 0 && (
        <div className="flex justify-end px-5 mb-3">
          <StadiumButton
            size="sm"
            variant="ghost"
            onClick={() => markAll.mutate()}
            loading={markAll.isPending}
            icon={<CheckCheck className="h-4 w-4" />}
          >
            {t("activity.markAllRead")}
          </StadiumButton>
        </div>
      )}

      <div className="px-5 space-y-2">
        {history.isError && (!history.isFetchNextPageError || denied) && (
          <ReadFailure
            hasData={!denied && !!history.data}
            pending={history.isFetching}
            onRetry={() => void history.refetch()}
          />
        )}
        {history.isError && (denied || !history.data) ? null : isLoading ? (
          Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="theme-skeleton h-16 animate-pulse rounded-2xl" />
          ))
        ) : !items.length ? (
          <div className="theme-muted flex flex-col items-center gap-3 rounded-[var(--radius-card)] border border-(--color-border-soft) bg-(--color-surface-high) py-16">
            <Bell aria-hidden className="h-10 w-10 text-(--brand-ink-text)" />
            <p className="text-sm">{t("activity.emptyNotifications")}</p>
          </div>
        ) : (
          items.map((n, i) => (
            <motion.button
              key={n.id}
              type="button"
              {...historyMotion(i, reduced)}
              onClick={() => openNotification(n)}
              className={cn(
                "glass-card w-full p-4 text-left cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-(--brand-ink-text)",
                !n.isRead && "border-(--brand-ink)/20 bg-(--brand-ink)/3",
              )}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    {!n.isRead && (
                      <span className="h-2 w-2 shrink-0 rounded-full bg-(--brand-ink)" />
                    )}
                    <p className="theme-title line-clamp-2 text-sm font-medium">
                      <EmojiText text={n.title} />
                    </p>
                    {/* The row says there is a picture or a clip inside; the
                        dialog shows it (panel C3). */}
                    {n.media ? (
                      n.media.kind === "video" ? (
                        <PlayCircle
                          className="theme-subtle h-3.5 w-3.5 shrink-0"
                          aria-label={t("notifications.mediaVideo")}
                          data-testid="row-media-video"
                        />
                      ) : (
                        <ImageIcon
                          className="theme-subtle h-3.5 w-3.5 shrink-0"
                          aria-label={t("notifications.mediaImage")}
                          data-testid="row-media-image"
                        />
                      )
                    ) : null}
                  </div>
                  <p className="theme-muted mt-1 line-clamp-1 text-xs">
                    <EmojiText text={firstSentence(n.body)} />
                  </p>
                </div>
                <p className="theme-subtle shrink-0 text-xs">{formatDateTime(n.createdAt)}</p>
              </div>
            </motion.button>
          ))
        )}
      </div>

      {/* The rest of the inbox. Until this existed the feed simply ended. */}
      {history.isFetchNextPageError && !denied && (
        <ReadFailure className="mx-5 mt-3" hasData pending={history.isFetching}
          onRetry={() => void history.fetchNextPage({ cancelRefetch: false })} />
      )}
      {hasNextPage && !history.isError && (
        <div className="mt-3 flex justify-center px-5">
          <StadiumButton
            size="sm"
            variant="ghost"
            disabled={history.isFetching}
            onClick={() => void fetchNextPage({ cancelRefetch: false })}
            loading={isFetchingNextPage}
          >
            {t("activity.showMore")}
          </StadiumButton>
        </div>
      )}

      <NotificationModal
        notification={selected}
        open={openId !== null}
        onOpenChange={(o) => {
          if (!o) setOpenId(null);
        }}
      />
    </div>
  );
}
