import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import type { Response } from "express";
import type { AdminClient } from "../../lib/admin-client.js";
import type { SessionStore } from "../../lib/session-store.js";
import { isSignedOutBy } from "../../infrastructure/redis/session.js";
import { firstAnswer } from "../../infrastructure/config-versions/within-budget.js";
import type { AuthRequest } from "../middleware/session.js";
import { resolveUserIdentity } from "../middleware/user-identity.js";
import { askSessionState } from "./session-revocation.js";
import { legacyGameAccount } from "./game35.js";
import { input50, live50, reply50 } from "./runtime40.js";

const active = new Map<string, number>();
let streams = 0;

/** Recheck the same signed-in account after an in-flight plugin call or
 * stream read. Never retry a write when the session changes mid-call. */
export async function pluginSessionValid(req: AuthRequest, userId: string, admin: AdminClient, store: SessionStore | null) {
  if (req.webSession) {
    if (!req.webSessionId || req.webSession.userId !== userId ||
        !await req.revalidateWebSession?.() || !admin.webAuth) return false;
    const state = await askSessionState(admin.webAuth, userId);
    return state.kind === "answered" && !isSignedOutBy(req.webSession, state.state);
  }
  const token: unknown = req.cookies?.reiwa_session;
  const session = typeof token === "string" && store ? await store.get(token) : null;
  return !!session?.telegramId && session.telegramId === req.telegramId &&
    await legacyGameAccount(admin.user.getSession({telegramId:session.telegramId})) === userId;
}

export function platform50(admin: AdminClient | null, store: SessionStore | null,
  enabled: () => Promise<boolean>, stream: boolean) {
  return async (req: AuthRequest, res: Response) => {
    res.set("Cache-Control", "private, no-store, no-transform");
    const parsed = (stream ? live50 : input50).safeParse(req.body);
    if (!parsed.success) return res.status(400).json(null);
    try {
      if (!admin || !await enabled()) return res.json(null);
      const identity = resolveUserIdentity(req);
      const {accountId, id, revision, requestId, route, args} = parsed.data;
      const userId = identity.userId ?? (identity.telegramId
        ? await legacyGameAccount(admin.user.getSession({telegramId:identity.telegramId}))
        : undefined);
      if (!userId || accountId !== userId) return res.status(409).json(null);
      const read = async (nonce: string) => reply50(await firstAnswer({
        budgetMs:9000,
        fetched:admin.user.callExtensionPlatform({userId}, {
          id, revision, requestId:nonce, route, args,
          ...((stream || parsed.data.readonly) && {readonly:true}),
        }),
      }));
      if (!stream) {
        const result = await read(requestId);
        if (result && (!await enabled() || !await pluginSessionValid(req,userId,admin,store))) {
          return res.status(409).json(null);
        }
        return res.json(result);
      }
      if (!("intervalMs" in parsed.data) || typeof parsed.data.intervalMs !== "number") return res.status(400).json(null);
      if ((active.get(userId) ?? 0) >= 3 || streams >= 96) return res.status(429).json(null);
      active.set(userId,(active.get(userId) ?? 0) + 1);
      streams++;
      const controller = new AbortController();
      const stop = () => controller.abort();
      const {signal} = controller;
      res.once("close",stop);
      const ttl = setTimeout(stop, 110_000);
      // Some WebKit versions only tear a cancelled stream down on its
      // next packet. Stop long before another storage read is due.
      const pulse = setInterval(() => {
        if (res.destroyed || res.writableNeedDrain) stop();
        else if (!signal.aborted) res.write(":ping\n\n");
      },1_000);
      try {
        res.set("Content-Type","text/event-stream; charset=utf-8");
        res.set("X-Accel-Buffering","no");
        res.flushHeaders();
        let last = "";
        let first = true;
        while (!signal.aborted && !res.destroyed && !res.writableNeedDrain) {
          if (!await enabled() || !await pluginSessionValid(req,userId,admin,store)) break;
          if (signal.aborted) return;
          const result = await read(first ? requestId : randomUUID());
          if (signal.aborted) return;
          // A sign-out while waiting on a query must suppress its result.
          if (!result || !await enabled() || !await pluginSessionValid(req,userId,admin,store)) break;
          if (signal.aborted || res.destroyed) return;
          const next = JSON.stringify(result);
          if (next !== last) res.write("data:" + next + "\n\n");
          last = next;
          first = false;
          await sleep(parsed.data.intervalMs, undefined, {signal});
        }
        if (!signal.aborted && !res.destroyed) res.write("data:null\n\n");
      } finally {
        clearTimeout(ttl);
        clearInterval(pulse);
        res.off("close", stop);
        streams--;
        const n = (active.get(userId) ?? 1) - 1;
        if (n > 0) active.set(userId,n);
        else active.delete(userId);
        if (!res.destroyed) res.end();
      }
    } catch {
      if (!res.headersSent && !res.destroyed) return res.status(503).json(null);
      if (!res.writableEnded && !res.destroyed) res.end();
    }
  };
}
