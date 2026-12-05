import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { attachGuestConversation, getGuestConversation } from "@/lib/api-client";
import { useSession } from "@/hooks/use-session";
import { cn } from "@/lib/utils";

/**
 * «Привязать анонимную переписку к аккаунту».
 *
 * A visitor who wrote to support before signing in owns that conversation
 * through an httpOnly cookie, and the BFF has had `POST /support/guest/attach`
 * for it all along — the cabinet simply never called it. So after signing in
 * the conversation stayed in the cookie, absent from the ticket list, with
 * nothing on screen saying it existed.
 *
 * Rendered on both ends of that flow: `/support` (where the conversation
 * SHOULD appear once claimed) and `/support/guest` (where it already does, for
 * a visitor who is signed in). Renders nothing when there is no conversation
 * to claim — `404` is the ordinary answer for almost everybody — and nothing
 * without a session, because the route needs the account as well as the cookie.
 */
export function AttachGuestConversation({ className }: { readonly className?: string } = {}) {
  const { t } = useTranslation();
  const { session } = useSession();
  const queryClient = useQueryClient();
  const signedIn = session !== null && session !== undefined;
  const { data: guest } = useQuery({
    queryKey: ["guest-conversation"],
    queryFn: () => getGuestConversation(),
    retry: false,
    staleTime: 60_000,
    enabled: signedIn,
  });
  const attach = useMutation({
    mutationFn: attachGuestConversation,
    onSuccess: () => {
      toast.success(t("support.attachGuestSuccess"));
      queryClient.removeQueries({ queryKey: ["guest-conversation"] });
      queryClient.invalidateQueries({ queryKey: ["tickets"] });
    },
    onError: () => toast.error(t("support.attachGuestError")),
  });
  if (!signedIn || !guest) return null;
  return (
    <div
      className={cn(
        "rounded-2xl border border-(--brand-ink)/25 bg-(--brand-ink)/5 p-4",
        className,
      )}
      data-testid="attach-guest-conversation"
    >
      <p className="text-sm font-medium text-[color:var(--brand-foreground)]">
        {t("support.attachGuestTitle")}
      </p>
      <p className="mt-1 text-xs text-[color:var(--brand-muted-foreground)]">
        {t("support.attachGuestHint")}
      </p>
      <button
        type="button"
        onClick={() => attach.mutate()}
        disabled={attach.isPending}
        className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-(--brand-primary) px-4 py-2 text-xs font-semibold text-(--brand-primary-fg) disabled:opacity-50 active:scale-95 transition-transform"
      >
        {attach.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
        {t("support.attachGuestAction")}
      </button>
    </div>
  );
}
