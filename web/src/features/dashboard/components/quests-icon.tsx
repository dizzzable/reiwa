/**
 * Quests entry icon + modal — the cabinet gamification surface.
 *
 * Renders a neutral-glass header button (distinct from the aggressive purchase
 * ring) with a subtle "glint" sheen to draw the eye, an unclaimed-count badge,
 * and a glass modal listing the quests relevant to the user with a manual
 * "Забрать" (claim) action. The whole entry hides when the user has no relevant
 * quests. Server (`GET /quests`) is the single source of truth.
 */
import { useEffect, useRef, useState, type JSX } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useReducedMotion } from "motion/react";
import { toast } from "sonner";
import {
  Download,
  Gift,
  Link2,
  Mail,
  Megaphone,
  Send,
  Sparkles,
  Star,
  Trophy,
  Users,
  type LucideIcon,
} from "lucide-react";

import {
  claimQuest,
  confirmPartnerVisit,
  getQuests,
  questIconUrl,
  startPartnerVisit,
  submitPartnerCode,
  type QuestCabinetItem,
  type QuestClaimResult,
  type QuestLocalizedText,
} from "@/lib/api-client/quests";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useBranding } from "@/lib/branding-provider";
import { useInstallPrompt } from "@/hooks/use-install-prompt";
import { cn } from "@/lib/utils";
import { subscriptionQueryKeys } from "@/lib/subscription-query-keys";
import { useIconDecor } from "@/lib/icon-decor";

/**
 * Preset glyphs an operator can pick for a quest.
 *
 * The keys the PANEL offers are the contract; an unlisted key falls through
 * to `Sparkles` with nothing said, so a operator picks "friends" in the panel
 * and the cabinet quietly draws a sparkle. `friends`, `channel` and `link`
 * were exactly that — offered there, missing here.
 */
const PRESET_ICONS: Record<string, LucideIcon> = {
  telegram: Send,
  mail: Mail,
  email: Mail,
  gift: Gift,
  trophy: Trophy,
  sparkles: Sparkles,
  star: Star,
  users: Users,
  invite: Users,
  friends: Users,
  megaphone: Megaphone,
  channel: Megaphone,
  link: Link2,
  install: Download,
};

export function QuestsIcon(): JSX.Element | null {
  const { t } = useTranslation();
  const reduceMotion = useReducedMotion();
  const [open, setOpen] = useState(false);
  // Above every early return: this cabinet has no lint rule for hook order,
  // and a conditional hook here took the whole cabinet down once already.
  const decor = useIconDecor("quests");

  const { data } = useQuery({
    queryKey: ["quests"],
    queryFn: getQuests,
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

  const quests = data?.quests ?? [];
  if (quests.length === 0) return null;
  const unclaimed = quests.filter((q) => q.claimable).length;
  // The operator's glyph, or the sparkle this cabinet ships.
  const QuestsGlyph = decor.Glyph ?? Sparkles;

  return (
    <>
      {/* The count sits OUTSIDE the button, and that is the whole point of this
          wrapper. The glint that sweeps across the icon needs `overflow-hidden`
          to stay inside the pill — and the badge was inside that same box,
          offset by `-right-1 -top-1` into the exact area the clip removes, so
          the corner of the number was sliced off. Two jobs, two boxes: the
          button clips its own animation, the wrapper carries the badge. */}
      <span className={cn("relative inline-flex", decor.effectClass)} style={decor.wrapperStyle}>
        <button
          onClick={() => setOpen(true)}
          aria-label={t("quests.iconAria")}
          className="relative flex h-9 w-9 items-center justify-center overflow-hidden rounded-[var(--radius-pill)] border border-[color:var(--color-border-soft)] bg-[color:var(--color-surface)] text-[color:var(--brand-muted-foreground)] transition-colors hover:bg-[color:var(--color-surface-high)] hover:text-[color:var(--brand-foreground)]"
        >
          <QuestsGlyph className="h-4 w-4" style={decor.glyphStyle} />
          {/* The built-in glint, and it stands down the moment an operator
              configures this icon — including when they configure it to have
              no effect, which is them saying so. Left unconditional it would
              run UNDER whatever they chose, so an icon set to pulse would
              pulse and glint at once, and one set to "none" would keep
              glinting. `effectChosen` is what tells those apart from an
              install that has never opened the tab, which must look exactly
              as it does today. */}
          {!reduceMotion && !decor.effectChosen && (
            <span
              aria-hidden
              className="animate-glint pointer-events-none absolute inset-y-0 -left-1/2 w-1/2"
              style={{
                background:
                  "linear-gradient(90deg, transparent, color-mix(in oklab, var(--brand-foreground) 55%, transparent), transparent)",
              }}
            />
          )}
        </button>
        {unclaimed > 0 && (
          <span className="pointer-events-none absolute -right-1 -top-1 z-10 flex h-4 min-w-[16px] items-center justify-center">
            <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-(--brand-primary) px-1 text-[9px] font-bold leading-none text-(--brand-primary-fg)">
              {unclaimed > 9 ? "9+" : unclaimed}
            </span>
          </span>
        )}
      </span>

      <QuestsDialog open={open} onOpenChange={setOpen} quests={quests} pointsBalance={data?.pointsBalance ?? 0} />
    </>
  );
}

// The profile entry opens only the quest list. Its grants do not include the dashboard balance or exchange link.
export function QuestsDialog({ open, onOpenChange, quests, pointsBalance, children }: {
  children?: JSX.Element;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  quests: QuestCabinetItem[];
  pointsBalance?: number;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {children && <DialogTrigger asChild>{children}</DialogTrigger>}
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{t("quests.title")}</DialogTitle>
          <DialogDescription>{t("quests.subtitle")}</DialogDescription>
        </DialogHeader>

        {pointsBalance !== undefined && <div className="flex items-center justify-between rounded-[var(--radius-item)] border border-[color:var(--color-border-soft)] bg-[color:var(--color-surface)] px-3 py-2 text-sm">
          <span className="text-[color:var(--brand-foreground)]">
            {t("quests.pointsBalance", { count: pointsBalance })}
          </span>
          <QuestsExchangeLink onNavigate={() => onOpenChange(false)} />
        </div>}

        <div className="mt-2 max-h-[55vh] space-y-2 overflow-y-auto">
          {quests.map((quest) => (
            <QuestRow key={quest.id} quest={quest} onClose={() => onOpenChange(false)} />
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function QuestsExchangeLink({ onNavigate }: { onNavigate: () => void }): JSX.Element {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <button
      type="button"
      onClick={() => {
        onNavigate();
        navigate("/referrals/exchange");
      }}
      className="text-xs font-medium text-(--brand-ink-text) hover:brightness-110"
    >
      {t("quests.exchangeLink")}
    </button>
  );
}

function QuestRow({
  quest,
  onClose,
}: {
  quest: QuestCabinetItem;
  onClose: () => void;
}): JSX.Element {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { botUsername } = useBranding();

  const claim = useMutation({
    mutationFn: () => claimQuest(quest.id),
    onSuccess: (result: QuestClaimResult) => {
      void queryClient.invalidateQueries({ queryKey: ["quests"] });
      void queryClient.invalidateQueries({ queryKey: ["profile", "extension-points"] });
      void queryClient.invalidateQueries({ queryKey: ["points-exchange-options"] });
      void queryClient.invalidateQueries({ queryKey: subscriptionQueryKeys.all });
      void queryClient.invalidateQueries({ queryKey: ["session"] });
      toast.success(
        result.promoCode
          ? t("quests.claimedPromo", { code: result.promoCode })
          : t("quests.claimed", { reward: rewardSummary(t, quest) }),
      );
    },
    onError: () => toast.error(t("quests.claimFailed")),
  });

  const IconGlyph = PRESET_ICONS[quest.iconRef] ?? Sparkles;

  return (
    <div className="flex items-center gap-3 rounded-[var(--radius-item)] border border-[color:var(--color-border-soft)] bg-[color:var(--color-surface)] p-3">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-item)] bg-(--brand-ink)/12 text-(--brand-ink)">
        {quest.iconKind === "SVG" && quest.iconRef.length > 0 ? (
          <img src={questIconUrl(quest.iconRef)} alt="" className="h-5 w-5" />
        ) : (
          <IconGlyph className="h-5 w-5" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        {/* Title: at most 2 lines; description wraps fully so operators' copy
            is not cut mid-word (cabinet quests dialog regression). */}
        <p className="line-clamp-2 break-words text-sm font-medium text-[color:var(--brand-foreground)]">
          {loc(quest.title, i18n.language)}
        </p>
        <p className="mt-0.5 whitespace-pre-wrap break-words text-xs leading-snug text-[color:var(--brand-muted-foreground)]">
          {loc(quest.description, i18n.language)}
        </p>
        <p className="mt-1 text-[11px] font-medium text-(--brand-ink-text)">
          {rewardSummary(t, quest)}
          {quest.type === "INVITE_FRIENDS" && quest.requiredFriends
            ? ` · ${t("quests.progress", { current: quest.progress, required: quest.requiredFriends })}`
            : ""}
        </p>
      </div>
      <div className="shrink-0">
        {quest.claimable ? (
          <button
            type="button"
            disabled={claim.isPending}
            onClick={() => claim.mutate()}
            className="rounded-[var(--radius-item)] bg-(--brand-primary) px-3 py-1.5 text-xs font-semibold text-(--brand-primary-fg) disabled:opacity-50"
          >
            {claim.isPending ? t("quests.claiming") : t("quests.claim")}
          </button>
        ) : quest.type === "SUBSCRIBE_CHANNEL" ? (
          botUsername ? (
            <a
              href={`https://t.me/${botUsername}?start=quest_channel_${quest.id}`}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => onClose()}
              className="rounded-[var(--radius-item)] border border-[color:var(--color-border-strong)] px-3 py-1.5 text-xs text-[color:var(--brand-foreground)] transition-colors hover:bg-[color:var(--color-surface-high)]"
            >
              {t("quests.actions.openBot")}
            </a>
          ) : null
        ) : quest.type === "PARTNER_TASK" ? (
          <PartnerAction quest={quest} />
        ) : quest.type === "INSTALL_PWA" ? (
          <InstallAction onClose={onClose} />
        ) : (
          questAction(quest.type) && (
            <button
              type="button"
              onClick={() => {
                onClose();
                navigate(questAction(quest.type)!.route);
              }}
              className="rounded-[var(--radius-item)] border border-[color:var(--color-border-strong)] px-3 py-1.5 text-xs text-[color:var(--brand-foreground)] transition-colors hover:bg-[color:var(--color-surface-high)]"
            >
              {t(questAction(quest.type)!.labelKey)}
            </button>
          )
        )}
      </div>
    </div>
  );
}

/**
 * The install quest's own control.
 *
 * When the browser has handed us a deferred `beforeinstallprompt`, THIS click
 * spends it — one tap, the system sheet, done. That is only possible from
 * here: the event must be spent inside a user gesture, so the alternative
 * (navigate, then press a second button) exists solely for the platforms with
 * no prompt to spend. iOS is the whole of that set in practice — Safari has
 * no such event at all — and there the settings sheet carries the Share →
 * Add-to-Home-Screen steps.
 *
 * Either way the quest completes server-side, from the first open OUT of the
 * installed app, not from this click. Nothing here asserts anything.
 */
function InstallAction({ onClose }: { onClose: () => void }): JSX.Element {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const install = useInstallPrompt();

  return (
    <button
      type="button"
      onClick={() => {
        if (install.canInstall) {
          void install.promptInstall();
          return;
        }
        onClose();
        navigate("/settings?install=1");
      }}
      className="rounded-[var(--radius-item)] border border-[color:var(--color-border-strong)] px-3 py-1.5 text-xs text-[color:var(--brand-foreground)] transition-colors hover:bg-[color:var(--color-surface-high)]"
    >
      {t("quests.actions.install")}
    </button>
  );
}

function PartnerAction({ quest }: { quest: QuestCabinetItem }): JSX.Element | null {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [code, setCode] = useState("");
  const [remaining, setRemaining] = useState<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Clear the dwell countdown on unmount — the Dialog unmounts its content and
  // the list can hide the row on refetch, so a bare setInterval would keep
  // ticking and call setRemaining on a dead component.
  useEffect(() => {
    return () => {
      if (timerRef.current !== null) clearInterval(timerRef.current);
    };
  }, []);

  const invalidate = (): void => {
    void queryClient.invalidateQueries({ queryKey: ["quests"] });
    void queryClient.invalidateQueries({ queryKey: ["session"] });
  };

  const codeMutation = useMutation({
    mutationFn: () => submitPartnerCode(quest.id, code.trim()),
    onSuccess: () => {
      invalidate();
      toast.success(t("quests.partner.verified"));
    },
    onError: () => toast.error(t("quests.partner.codeInvalid")),
  });

  const startMutation = useMutation({
    mutationFn: () => startPartnerVisit(quest.id),
    onSuccess: (r) => {
      if (r.landingUrl) window.open(r.landingUrl, "_blank", "noopener,noreferrer");
      setRemaining(quest.partnerVisitSeconds ?? 15);
      if (timerRef.current !== null) clearInterval(timerRef.current);
      timerRef.current = setInterval(() => {
        setRemaining((prev) => {
          if (prev === null || prev <= 1) {
            if (timerRef.current !== null) clearInterval(timerRef.current);
            timerRef.current = null;
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    },
    onError: () => toast.error(t("quests.partner.failed")),
  });

  const confirmMutation = useMutation({
    mutationFn: () => confirmPartnerVisit(quest.id),
    onSuccess: () => {
      invalidate();
      toast.success(t("quests.partner.verified"));
    },
    // On a server-side dwell rejection, reset so the user can restart the visit
    // instead of being stuck on a dead Confirm button.
    onError: () => {
      setRemaining(null);
      toast.error(t("quests.partner.failed"));
    },
  });

  const btn =
    "rounded-[var(--radius-item)] border border-[color:var(--color-border-strong)] px-3 py-1.5 text-xs text-[color:var(--brand-foreground)] transition-colors hover:bg-[color:var(--color-surface-high)] disabled:opacity-50";

  if (quest.partnerMethod === "manual_code") {
    return (
      // Stacked, not side by side, and the field is 128px wide — both because
      // of the `@media (pointer: coarse)` clamp in index.css, which raises
      // every `.glass-input.text-xs` to 16px on touch so iOS does not zoom the
      // dvh-locked shell on focus. At 16px an activation code needs ~110px of
      // content box; the old `w-24` left 78px, so the code scrolled inside its
      // own field. Widening it in a ROW would have taken that width off the
      // quest description beside it (which is already down to ~33px once the
      // Russian "Подтвердить" button is measured), so the two controls stack
      // and the whole action cell is narrower than it was.
      <div className="flex flex-col items-stretch gap-1.5">
        <input
          type="text"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          aria-label={t("quests.partner.codePlaceholder")}
          placeholder={t("quests.partner.codePlaceholder")}
          autoComplete="off"
          className="glass-input w-32 rounded-[var(--radius-item)] px-2 py-1.5 text-xs"
        />
        <button
          type="button"
          disabled={code.trim().length === 0 || codeMutation.isPending}
          onClick={() => codeMutation.mutate()}
          className={cn(btn, "bg-(--brand-primary) font-semibold text-(--brand-primary-fg)")}
        >
          {codeMutation.isPending ? t("quests.partner.submitting") : t("quests.partner.submitCode")}
        </button>
      </div>
    );
  }

  if (quest.partnerMethod === "postback") {
    if (!quest.partnerUrl) return null;
    // Postback rewards land asynchronously (the partner signs a callback to
    // rezeis), so surface that expectation — otherwise the row just looks stuck
    // after the user returns from the partner.
    return (
      <div className="flex flex-col items-end gap-1">
        <a
          href={quest.partnerUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${t("quests.partner.open")} ${t("quests.partner.newTab")}`}
          className={btn}
        >
          {t("quests.partner.open")}
        </a>
        <span className="max-w-[180px] text-right text-[10px] leading-tight text-[color:var(--brand-muted-foreground)]">
          {t("quests.partner.pendingPostback")}
        </span>
      </div>
    );
  }

  if (quest.partnerMethod === "timed_visit") {
    // Not started yet → open the partner link and begin the server-timed dwell.
    if (remaining === null) {
      return (
        <button
          type="button"
          disabled={startMutation.isPending || !quest.partnerUrl}
          onClick={() => startMutation.mutate()}
          className={btn}
        >
          {t("quests.partner.openVisit")}
        </button>
      );
    }
    // Dwell elapsed → the confirm is authoritative-checked server-side.
    if (remaining <= 0) {
      return (
        <button
          type="button"
          disabled={confirmMutation.isPending}
          onClick={() => confirmMutation.mutate()}
          className={cn(btn, "bg-(--brand-primary) font-semibold text-(--brand-primary-fg)")}
        >
          {t("quests.partner.confirmVisit")}
        </button>
      );
    }
    // Counting down. `aria-live="off"` — a per-second SR announcement would be
    // noise; the Confirm button becoming enabled is the meaningful state change.
    return (
      <span aria-live="off" className="text-xs text-[color:var(--brand-muted-foreground)]">
        {t("quests.partner.waitSeconds", { count: remaining })}
      </span>
    );
  }

  return null;
}

export function questAction(
  type: QuestCabinetItem["type"],
): { route: string; labelKey: string } | null {
  switch (type) {
    // Deep-link into the linking form itself, not the settings hub. The quest
    // row already declared the intent ("link Telegram"), so landing on
    // /settings and leaving the user to spot Конфиденциальность reads as a
    // dead end — support watched a user stall exactly there.
    case "LINK_TELEGRAM":
      return { route: "/settings/privacy?link=telegram", labelKey: "quests.actions.link" };
    case "LINK_EMAIL":
      return { route: "/settings/privacy?link=email", labelKey: "quests.actions.link" };
    case "INVITE_FRIENDS":
      return { route: "/referrals", labelKey: "quests.actions.invite" };
    // Same reasoning as the linking rows: the settings hub has twelve entries
    // and "install the app" is one of them. The parameter opens the install
    // sheet on arrival, so the tap that started here ends where it meant to.
    //
    // NOT reached from the row — `InstallAction` handles INSTALL_PWA before
    // this function is consulted, because the browser can sometimes install
    // the app in place and a route is the wrong answer when it can. This arm
    // is the fallback for anywhere else that asks, and for the day the row's
    // own branch goes away; `quest-action-route` pins the destination it must
    // still name. Keeping it costs a line and removing it would delete the
    // only written record of where the quest is meant to lead.
    case "INSTALL_PWA":
      return { route: "/settings?install=1", labelKey: "quests.actions.install" };
    default:
      return null;
  }
}

function rewardSummary(t: (k: string, o?: Record<string, unknown>) => string, quest: QuestCabinetItem): string {
  switch (quest.rewardType) {
    case "POINTS":
      return t("quests.reward.points", { count: quest.rewardAmount });
    case "DAYS":
      return t("quests.reward.days", { count: quest.rewardAmount });
    case "DISCOUNT":
      return t("quests.reward.discount", { count: quest.rewardAmount });
    case "TRAFFIC":
      return t("quests.reward.traffic", { count: quest.rewardAmount });
    case "PROMOCODE":
      return t("quests.reward.promocode");
    default:
      return "";
  }
}

function loc(text: QuestLocalizedText, lang: string): string {
  const key = lang.startsWith("ru") ? "ru" : "en";
  return text[key] || text.en || text.ru || "";
}
