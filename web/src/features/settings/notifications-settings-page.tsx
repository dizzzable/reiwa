/**
 * NotificationsSettingsPage
 * ─────────────────────────
 * Browser web-push opt-in + the switches for the subscription notices (the
 * expiry reminders and «Помощь с подключением»). Reached from the
 * Notifications hub.
 *
 * The expiry switches used to be seven `<Switch defaultChecked>` with no
 * handler, no state and no mutation: no route accepted a preference, no
 * column stored one, and the send decision was operator-global. Two of the
 * seven governed reminders no emitter has ever produced — two and three days
 * AFTER expiry — so even a working switch would have controlled nothing.
 *
 * They are driven by the server now, and `available` decides WHICH appear:
 * the panel ships ahead of this image, so a switch this cabinet knows about
 * but that panel does not honour must not be drawn at all.
 */

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, Smartphone, Trash2 } from "lucide-react";
import { BackButton } from "@/components/ui/back-button";
import { toast } from "sonner";
import { formatDateTime } from "@/lib/utils";

import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import {
  detectPushSupport,
  ensurePushSubscription,
  getCurrentSubscription,
  subscribeToPush,
  unsubscribeFromPush,
  type PushSupportStatus,
} from "@/lib/push";
import {
  getPushPublicKey,
  getPushSubscriptions,
  removePushSubscription,
  getNotificationPreferences,
  updateNotificationPreferences,
  type NotificationPreferences,
} from "@/lib/api-client";
import { isTelegramMiniAppSurface } from "@/lib/telegram-launch-params";

export default function NotificationsSettingsPage() {
  const { t } = useTranslation();

  return (
    <div className="min-h-full pb-6">
      <div className="flex items-center gap-3 px-5 pt-6 pb-4">
        <BackButton fallback="/settings/notifications" label={t("common.back")} />
        <h1 className="text-lg font-semibold">{t("notifications.settingsTitle")}</h1>
      </div>

      <div className="mx-5 space-y-6">
        <BrowserPushSection />

        <PushDevicesSection />

        <NotificationSwitches />

        <p className="text-xs text-[var(--brand-muted-foreground)]">{t("notifications.hint")}</p>
      </div>
    </div>
  );
}

/**
 * Browser web-push opt-in card. Probes capability on mount, shows a
 * contextual hint when push isn't available, and drives subscribe /
 * unsubscribe through `lib/push`.
 */
function BrowserPushSection() {
  const { t } = useTranslation();
  const [support, setSupport] = useState<PushSupportStatus | null>(null);
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pushConfigured, setPushConfigured] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const { publicKey } = await getPushPublicKey();
        if (cancelled) return;
        setPushConfigured(publicKey.trim().length > 0);
      } catch {
        if (cancelled) return;
        setPushConfigured(false);
      }
      const cap = detectPushSupport();
      if (cancelled) return;
      setSupport(cap);
      if (cap === "supported" || cap === "permission-denied") {
        const current = await getCurrentSubscription();
        if (cancelled) return;
        if (current === null) {
          setIsSubscribed(false);
          return;
        }
        // THE SWITCH MUST MEAN "THE SERVER CAN REACH THIS BROWSER".
        //
        // It used to mean "this browser holds a subscription object", which is
        // a different fact and the one that cannot be acted on. A second
        // device, a reinstalled app, an account signed in after another one,
        // an endpoint pruned by the panel's 410 sweep — in every one of those
        // the browser still holds a subscription, so the switch read ON, no
        // notification ever arrived, and there was nothing left to switch on.
        // `ensurePushSubscription()` re-registers the endpoint against the
        // account signed in NOW (idempotent, never prompts) and answers
        // whether that landed. A blip answers `false`, which leaves the switch
        // OFF and therefore usable — the honest direction for a wrong guess.
        const bound = await ensurePushSubscription();
        if (cancelled) return;
        setIsSubscribed(bound);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (pushConfigured === false) return null;
  if (support === "unsupported-browser") return null;
  if (support === null || pushConfigured === null) {
    return (
      <div className="space-y-3">
        <p className="text-sm font-medium text-[var(--brand-foreground)]">{t("notifications.pushSection")}</p>
        <div className="theme-skeleton h-24 animate-pulse rounded-2xl" />
      </div>
    );
  }

  const handleToggle = async (checked: boolean): Promise<void> => {
    if (busy) return;
    setBusy(true);
    try {
      if (checked) {
        const result = await subscribeToPush();
        if (result.ok) {
          setIsSubscribed(true);
          toast.success(t("notifications.pushEnabled"));
        } else {
          setSupport(detectPushSupport());
          toast.error(t("notifications.pushEnableFailed"));
        }
      } else {
        await unsubscribeFromPush();
        setIsSubscribed(false);
        toast.success(t("notifications.pushDisabledLocally"));
      }
    } finally {
      setBusy(false);
    }
  };

  const isIOS = support === "unsupported-ios-not-installed";
  // `detectPushSupport()` reaches this verdict from the UA plus display-mode,
  // and both are satisfied inside the Telegram Mini App on iPhone — Telegram
  // for iOS sends Safari's own user agent unchanged. The verdict itself is
  // right there (iOS web push really does require an installed PWA); the
  // remedy printed underneath it was not, because that webview has no Share →
  // Add to Home Screen menu to open. Same defect as the Settings install row,
  // same authoritative signal.
  const inTelegram = isTelegramMiniAppSurface();
  const isPermissionDenied = support === "permission-denied";
  const interactiveDisabled = isIOS || isPermissionDenied || busy;

  return (
    <div className="space-y-3">
      <p className="text-sm font-medium text-[var(--brand-foreground)]">{t("notifications.pushSection")}</p>
      <div className="rounded-2xl border border-[var(--color-border-soft)] bg-[var(--color-surface)] p-4 space-y-3">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-500/15 text-blue-400">
            <Bell className="h-5 w-5" />
          </div>
          <div className="flex-1 space-y-2">
            <p className="text-sm text-[var(--brand-foreground)]">{t("notifications.pushDescription")}</p>
            <p className="text-xs text-(--brand-ink-text)/90">{t("notifications.pushBroadcastsHint")}</p>
            <div className="flex items-center justify-between">
              <Label className="text-sm text-[var(--brand-foreground)] cursor-pointer">
                {isSubscribed
                  ? t("notifications.pushToggleEnabled")
                  : t("notifications.pushToggleEnable")}
              </Label>
              <Switch
                checked={isSubscribed}
                disabled={interactiveDisabled}
                onCheckedChange={handleToggle}
                aria-label={t("notifications.pushToggleEnable")}
              />
            </div>
          </div>
        </div>

        {isIOS && (
          <div className="flex items-start gap-2 rounded-xl bg-amber-500/10 border border-amber-500/20 px-3 py-2">
            <Smartphone className="h-4 w-4 mt-0.5 text-amber-400 shrink-0" aria-hidden />
            <div className="text-xs text-amber-200/90 space-y-0.5">
              <p>{t("notifications.pushIosInstall")}</p>
              <p className="text-amber-200/70">
                {inTelegram
                  ? t("notifications.pushIosInstallHowTelegram")
                  : t("notifications.pushIosInstallHow")}
              </p>
            </div>
          </div>
        )}
        {isPermissionDenied && (
          <p className="rounded-xl bg-(--brand-ink)/10 border border-(--brand-ink)/20 px-3 py-2 text-xs text-(--brand-ink-text)">
            {t("notifications.pushPermissionDenied")}
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * «Устройства с push» — every browser the ACCOUNT has notifications bound to,
 * not just the one this page runs in.
 *
 * Until this existed the screen had one switch, and it could only ever describe
 * "this browser": a push still arriving on an old phone, or in a browser the
 * customer no longer uses, was neither visible nor removable from the cabinet.
 * The list is account-scoped by the BFF (the id comes from the session), and
 * the panel sends only the endpoint's HOST — a push endpoint is a capability
 * URL and has no business in a page.
 */
function PushDevicesSection() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ["push-subscriptions"],
    queryFn: getPushSubscriptions,
    staleTime: 30_000,
    // A panel older than the route answers 404 → the BFF answers an empty list;
    // any other failure must not turn this screen into an error page.
    retry: false,
  });
  const remove = useMutation({
    mutationFn: removePushSubscription,
    onSuccess: () => {
      toast.success(t("notifications.pushDevicesRemoved"));
      void queryClient.invalidateQueries({ queryKey: ["push-subscriptions"] });
    },
    onError: () => toast.error(t("notifications.pushDevicesRemoveFailed")),
  });

  const rows = data?.subscriptions ?? [];
  if (isLoading) return null;

  return (
    <div className="space-y-3" data-testid="push-devices">
      <p className="text-sm font-medium text-[var(--brand-foreground)]">
        {t("notifications.pushDevicesTitle")}
      </p>
      <div className="rounded-2xl border border-[var(--color-border-soft)] bg-[var(--color-surface)] p-4 space-y-3">
        <p className="text-xs text-(--brand-ink-text)/90">{t("notifications.pushDevicesHint")}</p>
        {rows.length === 0 ? (
          <p className="text-xs text-[var(--brand-muted-foreground)]">
            {t("notifications.pushDevicesEmpty")}
          </p>
        ) : (
          rows.map((row) => (
            <div key={row.id} className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-sm text-[var(--brand-foreground)]">
                  {row.userAgent?.trim() || t("notifications.pushDevicesUnknown")}
                </p>
                <p className="text-xs text-[var(--brand-muted-foreground)]">
                  {row.endpointHost ? `${row.endpointHost} · ` : ""}
                  {t("notifications.pushDevicesLastSeen", { date: formatDateTime(row.lastSeenAt) })}
                </p>
              </div>
              <button
                type="button"
                onClick={() => remove.mutate(row.id)}
                disabled={remove.isPending}
                aria-label={t("notifications.pushDevicesRemove")}
                title={t("notifications.pushDevicesRemove")}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--brand-muted-foreground)] transition-colors hover:text-red-400 disabled:opacity-50"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

/**
 * The switches, keyed by the notification type each one silences.
 *
 * The two "after 2 days" / "after 3 days" rows are gone: no emitter produces
 * those reminders, so those controls governed nothing even in principle.
 * «Через 3, 7 и 14 дней после» are the panel's «Возврат покупателя» reminders
 * (15.10.2026): off until the operator turns them on, and `available` lists
 * them only then — so the subscriber sees exactly the ones that are sent.
 *
 * `connect_help` — «Помощь с подключением» — is ONE switch for two types: the
 * panel files the trial-and-gift notice (`connect_help_trial`) under the same
 * key, so there is nothing a second row could switch that this one does not.
 *
 * The add-on pair — a paid add-on three days before it ends, and when it has —
 * is one switch per moment too: the panel files the device add-on's notices
 * (their own words for what happens to the devices) under these two keys.
 */
const NOTIFICATION_SWITCHES: ReadonlyArray<{
  type: string;
  labelKey: string;
  group: "before" | "after" | "connect" | "addons" | "broadcasts";
  /** A line under the switch, for a type whose name alone does not say when it comes. */
  hintKey?: string;
}> = [
  { type: "expires_in_3_days", labelKey: "notifications.days3", group: "before" },
  { type: "expires_in_2_days", labelKey: "notifications.days2", group: "before" },
  { type: "expires_in_1_days", labelKey: "notifications.days1", group: "before" },
  // The last hours — the panel's extra reminders, offered only while the
  // operator has them on (Rezeis Admin 0.9.7.76+).
  { type: "expires_in_3_hours", labelKey: "notifications.hours3", group: "before" },
  { type: "expires_in_1_hour", labelKey: "notifications.hour1", group: "before" },
  { type: "expired", labelKey: "notifications.dayOf", group: "before" },
  { type: "expired_1_day_ago", labelKey: "notifications.after1", group: "after" },
  { type: "expired_3_days_ago", labelKey: "notifications.after3", group: "after" },
  { type: "expired_7_days_ago", labelKey: "notifications.after7", group: "after" },
  { type: "expired_14_days_ago", labelKey: "notifications.after14", group: "after" },
  {
    type: "connect_help",
    labelKey: "connectHelp.settingsSwitch",
    group: "connect",
    hintKey: "connectHelp.settingsHint",
  },
  { type: "addon_ends_in_3_days", labelKey: "notifications.addonEndsSoon", group: "addons" },
  { type: "addon_ended", labelKey: "notifications.addonEnded", group: "addons" },
  // «Рассылки» — the operator's own news and promotions. A broadcast is the
  // one message that reaches every customer on every surface (Telegram, push,
  // the feed and — since this release — the inbox), so a person must be able
  // to stop it here rather than only through the «Отписаться» link in a single
  // letter. Offered only while the panel lists it (`available`).
  {
    type: "broadcast",
    labelKey: "notifications.broadcasts",
    group: "broadcasts",
    hintKey: "notifications.broadcastsHint",
  },
];

/** One key, so the optimistic write and the read cannot drift apart. */
const PREFS_KEY = ["notification-preferences"] as const;

function NotificationSwitches() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const { data } = useQuery({
    queryKey: PREFS_KEY,
    queryFn: ({ signal }) => getNotificationPreferences({ signal }),
    staleTime: 60_000,
  });

  const save = useMutation({
    mutationFn: (patch: Record<string, boolean>) => updateNotificationPreferences(patch),
    // The switch moves on the tap, not on the answer. Reading `checked`
    // straight from the query cache meant nothing happened at all until the
    // round trip came back — on a phone that is a control that looks broken,
    // and the natural response is to tap it again.
    onMutate: async (patch) => {
      await queryClient.cancelQueries({ queryKey: PREFS_KEY });
      const previous = queryClient.getQueryData<NotificationPreferences>(PREFS_KEY);
      if (previous !== undefined) {
        queryClient.setQueryData<NotificationPreferences>(PREFS_KEY, {
          ...previous,
          prefs: { ...previous.prefs, ...patch },
        });
      }
      return { previous };
    },
    onSuccess: (result) => {
      queryClient.setQueryData(PREFS_KEY, result);
    },
    onError: (_error, _patch, context) => {
      // The switch springs back, because the value it was showing is not the
      // value the server holds. Leaving it moved is how the old screen felt.
      if (context?.previous !== undefined) {
        queryClient.setQueryData(PREFS_KEY, context.previous);
      }
      void queryClient.invalidateQueries({ queryKey: PREFS_KEY });
      toast.error(t("notifications.prefsSaveFailed"));
    },
  });

  // Only what the panel says it honours. An empty list — an older panel, or
  // an unreachable one — draws no switches rather than dead ones.
  const available = new Set(data?.available ?? []);
  const rows = NOTIFICATION_SWITCHES.filter((row) => available.has(row.type));
  if (rows.length === 0) return null;

  const isOn = (type: string): boolean => data?.prefs?.[type] !== false;

  const renderGroup = (title: string, group: typeof rows) =>
    group.length === 0 ? null : (
      <div className="space-y-3">
        <p className="text-sm font-medium text-[var(--brand-foreground)]">{title}</p>
        <div className="rounded-2xl border border-[var(--color-border-soft)] bg-[var(--color-surface)] p-4 space-y-4">
          {group.map((row, index) => (
            <div key={row.type}>
              {index > 0 && <Separator className="mb-4 bg-[var(--color-border-soft)]" />}
              <NotifToggle
                label={t(row.labelKey)}
                checked={isOn(row.type)}
                onCheckedChange={(next) => save.mutate({ [row.type]: next })}
              />
              {row.hintKey ? (
                <p className="mt-2 text-xs text-[var(--brand-muted-foreground)]">{t(row.hintKey)}</p>
              ) : null}
            </div>
          ))}
        </div>
      </div>
    );

  return (
    <>
      {renderGroup(t("notifications.beforeExpiry"), rows.filter((r) => r.group === "before"))}
      {renderGroup(t("notifications.afterExpiry"), rows.filter((r) => r.group === "after"))}
      {renderGroup(t("connectHelp.settingsGroup"), rows.filter((r) => r.group === "connect"))}
      {renderGroup(t("notifications.addonsGroup"), rows.filter((r) => r.group === "addons"))}
      {renderGroup(t("notifications.broadcastsGroup"), rows.filter((r) => r.group === "broadcasts"))}
    </>
  );
}

function NotifToggle({
  label,
  checked,
  disabled = false,
  onCheckedChange,
}: {
  label: string;
  checked: boolean;
  /** Optional: the expiry rows stay live, because they move optimistically. */
  disabled?: boolean;
  onCheckedChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between">
      <Label className="text-sm text-[var(--brand-foreground)] cursor-pointer">{label}</Label>
      <Switch
        checked={checked}
        disabled={disabled}
        onCheckedChange={onCheckedChange}
        aria-label={label}
      />
    </div>
  );
}

