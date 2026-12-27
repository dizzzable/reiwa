/**
 * useUserRealtime
 * ───────────────
 * Subscribes the PWA to per-user realtime events streamed from
 * rezeis-admin via the reiwa BFF.
 *
 * Flow
 *   reiwa-admin SystemEventsService.emit()
 *      → RealtimeGateway.broadcast (existing admin channel)
 *      → UserRealtimeService.fanOut (new — fans whitelist events to subscribers)
 *      → /api/internal/user/:telegramId/stream (SSE, internal-only)
 *      → reiwa BFF /api/v1/realtime/stream (proxies SSE 1:1)
 *      → EventSource in this hook
 *      → React Query cache invalidation + optional toast
 *
 * Behaviour
 *   - Connects only when the user is authenticated (`useSession()`).
 *   - Uses the browser's built-in `EventSource` reconnection (with the
 *     `withCredentials: true` flag so the reiwa session cookie is sent).
 *   - Invalidates a small set of React Query keys based on event type;
 *     pages that read those keys auto-refetch when something happens.
 *   - Optional `onEvent` callback for components that want the raw
 *     stream (e.g. a notifications drawer with a toast on every event).
 *   - `realtime.unavailable` (reiwa's own control-plane frame, sent when the
 *     panel is unreachable) is registered explicitly. A TYPED SSE event is
 *     delivered ONLY to a listener registered under that exact name, so an
 *     unregistered name is written by the server, parsed by the browser and
 *     then dropped on the floor — which is what used to happen to this one.
 */
import { setSupportStream } from '@/lib/support-connection';
import { useEffect, useLayoutEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { useSession } from "./use-session";
import { realtimeEventText } from "./realtime-event-copy";
import { terminateDeletedUserSession } from "./user-realtime-session-policy";
import { signOut } from "@/lib/api-client";
import {
  userRealtimeQueryKeysByType,
  type UserRealtimeQueryKey,
} from "@/lib/user-realtime-query-keys";

export type UserRealtimeCategory =
  | "SUBSCRIPTION"
  | "PAYMENT"
  | "PROMOCODE"
  | "REFERRAL"
  | "NOTIFICATION";

export interface UserRealtimeEvent {
  type: string;
  category: UserRealtimeCategory;
  severity: "INFO" | "WARNING" | "ERROR";
  message: string;
  metadata: Record<string, unknown>;
  timestamp: string;
}

interface UseUserRealtimeOptions {
  /** Optional raw-stream observer. */
  readonly onEvent?: (event: UserRealtimeEvent) => void;
  /** Whether to surface WARNING/ERROR severity as a sonner toast. Default true. */
  readonly showToasts?: boolean;
}

/** Always invalidate notifications — every event also gets persisted there. */
const ALWAYS_INVALIDATE: readonly UserRealtimeQueryKey[] = [
  ["activity", "notifications"],
  ["activity", "notifications-unread-count"],
  // Cabinet feed + dashboard bell query keys.
  ["notifications"],
  // Prefix invalidation also reaches the unread count and paged feed.
];

const DEBOUNCE_MS = 400;

export function useUserRealtime(options: UseUserRealtimeOptions = {}): void {
  const { isAuthenticated, session } = useSession();
  const account = session?.id;
  const queryClient = useQueryClient();
  // Through a ref, not a dependency. `t` is a new function on every language
  // change, and putting it in the effect's deps would tear down and rebuild the
  // EventSource whenever the customer switches language — dropping whatever the
  // stream was mid-way through delivering.
  const { t } = useTranslation();
  const tRef = useRef(t);
  const onEventRef = useRef(options.onEvent);
  useLayoutEffect(() => {
    tRef.current = t;
    onEventRef.current = options.onEvent;
  }, [t, options.onEvent]);
  const showToasts = options.showToasts ?? true;

  useEffect(() => {
    if (!isAuthenticated) return;
    if (typeof EventSource === "undefined") return;

    const eventSource = new EventSource("/api/v1/realtime/stream", {
      withCredentials: true,
    });

    const pending = new Map<string, ReturnType<typeof setTimeout>>();
    let terminal = false;
    function clearPendingInvalidations(): void {
      pending.forEach((handle) => clearTimeout(handle));
      pending.clear();
    }

    function scheduleInvalidate(key: UserRealtimeQueryKey): void {
      if (terminal) return;
      const cacheKey = key.join("::");
      const existing = pending.get(cacheKey);
      if (existing) clearTimeout(existing);
      pending.set(
        cacheKey,
        setTimeout(() => {
          pending.delete(cacheKey);
          queryClient.invalidateQueries({ queryKey: key });
        }, DEBOUNCE_MS),
      );
    }

    let firstReady = true;
    function handle(event: UserRealtimeEvent): void {
      if (terminal) return;
      if (event.type === "realtime.ready") {
        setSupportStream(eventSource, event.metadata?.supportChanges === true);
        if (!firstReady) {
          scheduleInvalidate(["tickets"]);
          scheduleInvalidate(["ticket"]);
        }
      }
      if (event.type === "support.changed") {
        scheduleInvalidate(["tickets"]);
        scheduleInvalidate(["ticket"]);
        scheduleInvalidate(["notifications"]);
        scheduleInvalidate(["activity", "notifications"]);
        scheduleInvalidate(["activity", "notifications-unread-count"]);
        return;
      }
      // Initial reads already run on mount. Reconcile again after reconnect.
      if (event.type === "realtime.ready" && firstReady) {
        firstReady = false;
        onEventRef.current?.(event);
        return;
      }
      const keys = userRealtimeQueryKeysByType[event.type];
      if (keys) for (const key of keys) scheduleInvalidate(key);
      for (const key of ALWAYS_INVALIDATE) scheduleInvalidate(key);

      if (showToasts) {
        // THIS CABINET'S WORDS, in the customer's language — not the sentence
        // the panel sent. See `realtime-event-copy`: that sentence used to be
        // the operator's own, English, naming the Remnawave profile built
        // around the customer's login. It is neutral now, and it is still one
        // language for a bilingual cabinet.
        const text = realtimeEventText(tRef.current, event);
        if (event.severity === "ERROR") {
          toast.error(text);
        } else if (event.severity === "WARNING") {
          toast.warning(text);
        } else if (event.type !== "realtime.ready") {
          // INFO events: keep silent except on explicit user-facing types.
          // The map above is intentionally narrow to avoid toast spam.
          if (event.category === "SUBSCRIPTION" || event.category === "PAYMENT") {
            toast.success(text);
          }
        }
      }

      onEventRef.current?.(event);
    }

    // The server uses `event:` lines for typed events, but
    // `EventSource.addEventListener` needs each name registered. We
    // register a fallback `message` listener (default channel) AND a
    // listener per known event type so consumers see the correct
    // `event` field too.
    function parse(rawData: string): UserRealtimeEvent | null {
      try {
        return JSON.parse(rawData) as UserRealtimeEvent;
      } catch {
        return null;
      }
    }

    function onMessage(messageEvent: MessageEvent): void {
      const event = parse(messageEvent.data);
      if (event) handle(event);
    }

    function onUserDeleted(): void {
      if (terminal) return;
      terminal = true;
      setSupportStream(eventSource, false);
      void terminateDeletedUserSession({
        closeRealtime: () => eventSource.close(),
        clearPendingInvalidations,
        cancelQueries: () =>
          queryClient.cancelQueries(undefined, { silent: true }),
        clearQueryCache: () => queryClient.clear(),
        signOut,
        redirectToSignIn: () => window.location.replace("/sign-in"),
      });
    }

    // Transport-state frame from reiwa itself — the panel is unreachable
    // (rejected the stream, refused the connection, or went silent long
    // enough to trip reiwa's upstream idle watchdog).
    //
    // Deliberately NOT routed through `handle()`. A control-plane frame must
    // not run the ALWAYS_INVALIDATE refetches, or an outage turns a reconnect
    // storm into a refetch storm on top of it. Reconnection needs nothing
    // from us either: reiwa closes the stream, and the browser reconnects
    // after the `retry:` interval reiwa sent with the frame.
    function onUnavailable(messageEvent: MessageEvent): void {
      setSupportStream(eventSource, false);
      firstReady = false;
      const event = parse(messageEvent.data);
      if (event) onEventRef.current?.(event);
    }

    eventSource.addEventListener("message", onMessage);
    eventSource.addEventListener("user.deleted", onUserDeleted);
    eventSource.addEventListener(
      "realtime.unavailable",
      onUnavailable as EventListener,
    );
    // Server sends each event with a `event: <type>` line; register the
    // wildcard listeners for all whitelisted types. Browser dispatches
    // them on the matching listener, the generic `message` handler is
    // not invoked for typed events.
    const knownTypes = [
      "realtime.ready",
      "support.changed",
      ...Object.keys(userRealtimeQueryKeysByType),
    ];
    for (const type of knownTypes) {
      eventSource.addEventListener(type, onMessage as EventListener);
    }

    eventSource.onerror = () => {
      setSupportStream(eventSource, false);
      firstReady = false;
      // Browser auto-reconnects on transient errors. We deliberately
      // don't close the source here — closing kills the auto-reconnect
      // and forces a fresh tab open to recover.
    };

    return () => {
      terminal = true;
      setSupportStream(eventSource, false);
      eventSource.close();
      clearPendingInvalidations();
    };
  }, [isAuthenticated, account, queryClient, showToasts]);
}
