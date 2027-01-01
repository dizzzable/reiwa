/**
 * NotificationModal
 * ─────────────────
 * Full-content view of a single notification / broadcast. The feed shows only
 * the title + first sentence; tapping a broadcast opens this dialog with the
 * complete body (custom-emoji shortcodes animated via `EmojiText`) and date.
 *
 * A broadcast's picture, GIF or clip and its link buttons (panel C3) are drawn
 * here too: they used to reach the Telegram chat only. The video never plays
 * on its own and starts muted — a feed is read in public places.
 */
import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { copyText } from "@/features/connect/clipboard";
import { useNavigate } from "react-router";
import { useTranslation } from "react-i18next";

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmojiText } from "@/components/ui/emoji-text";
import { formatDateTime, openExternalUrl } from "@/lib/utils";
import type { NotificationLinkButton, NotificationMedia, PresentedNotification } from "@/types/api";

function PrizeCopy({ code }: { readonly code: string }) {
  const { t } = useTranslation();
  const [state, setState] = useState<"idle" | "pending" | "copied" | "failed">("idle");
  return (
    <div className="space-y-1">
      <button type="button" disabled={state === "pending"}
        className="glass-card flex min-h-11 w-full items-center justify-center gap-2 rounded-[var(--radius-item)] px-3 py-2 text-sm font-medium"
        onClick={async () => {
          setState("pending");
          setState(await copyText(code) ? "copied" : "failed");
        }}>
        {state === "copied" ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />}
        {t("notifications.copyPrize")}
      </button>
      <p role="status" className="theme-muted text-center text-xs">
        {state === "copied" ? t("common.copied") : state === "failed" ? t("notifications.copyPrizeFailed") : null}
      </p>
    </div>
  );
}

export function NotificationModal({
  notification,
  open,
  onOpenChange,
}: {
  readonly notification: PresentedNotification | null;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  if (!notification) return null;

  const buttons = notification.buttons ?? [];
  // Only an unambiguous code in a personal host award. Never copy a URL,
  // the message body or a similar-looking token in an arbitrary broadcast.
  const prizes = notification.type === "PLUGIN_PROMOCODE"
    ? notification.body?.match(/(?:^|\s)GAME-[A-F0-9]{24}(?=\s|$)/g)
    : null;

  function follow(button: NotificationLinkButton): void {
    if (button.url.startsWith("/")) {
      // A path inside the cabinet (the promo's `/promo?code=…`): the dialog
      // closes and the page opens in place, as any in-app link does.
      onOpenChange(false);
      navigate(button.url);
      return;
    }
    // Through the Mini App bridge when there is one, a new tab otherwise.
    openExternalUrl(button.url);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="pr-6">
            <EmojiText text={notification.title} />
          </DialogTitle>
        </DialogHeader>
        <p className="theme-subtle text-[11px]">
          {formatDateTime(notification.createdAt)}
        </p>
        <div className="max-h-[60vh] space-y-3 overflow-y-auto">
          {notification.media ? <NotificationMediaView media={notification.media} /> : null}
          <div className="theme-title select-text whitespace-pre-wrap break-words text-sm leading-relaxed">
            {notification.body
              ? <EmojiText text={notification.body} />
              : <span className="theme-muted">{t("notifications.emptyBody")}</span>}
          </div>
          {prizes?.length === 1 && <PrizeCopy key={notification.id} code={prizes[0]!.trim()} />}
          {buttons.length > 0 ? (
            <div className="flex flex-col gap-2">
              {buttons.map((button) => (
                <a
                  key={`${button.label}|${button.url}`}
                  href={button.url}
                  target={button.url.startsWith("/") ? undefined : "_blank"}
                  rel={button.url.startsWith("/") ? undefined : "noopener noreferrer"}
                  onClick={(event) => {
                    event.preventDefault();
                    follow(button);
                  }}
                  className="glass-card block w-full rounded-xl px-4 py-2.5 text-center text-sm font-medium"
                >
                  <EmojiText text={button.label} />
                </a>
              ))}
            </div>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** A picture or a GIF inline; a clip as a muted player with controls, never autoplaying. */
export function NotificationMediaView({ media }: { readonly media: NotificationMedia }) {
  const { t } = useTranslation();
  if (media.kind === "video") {
    return (
      <video
        src={media.url}
        controls
        muted
        playsInline
        preload="metadata"
        aria-label={t("notifications.mediaVideo")}
        className="w-full rounded-xl bg-black/5"
      />
    );
  }
  return (
    <img
      src={media.url}
      alt={t("notifications.mediaImage")}
      loading="lazy"
      decoding="async"
      className="aspect-video max-h-80 w-full rounded-xl object-contain"
    />
  );
}
