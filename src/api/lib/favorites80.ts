import { z } from "zod/v4";
import type { AdminClient } from "../../lib/admin-client.js";
import type { SessionStore } from "../../lib/session-store.js";
import type { AuthRequest } from "../middleware/session.js";
import { resolveUserIdentity } from "../middleware/user-identity.js";
import { legacyGameAccount } from "./game35.js";
import { pluginSessionValid } from "./platform50.js";
import type { Response } from "express";

const accountId = z.string().min(1).max(96);
const item = {id:z.uuid(), revision:z.int().min(1).max(2147483647)};
const request = z.discriminatedUnion("action",[
  z.strictObject({action:z.literal("favorites"),accountId}),
  z.strictObject({action:z.literal("favorite"),accountId,...item,enabled:z.boolean()}),
]);
const response = z.strictObject({
  accountId,items:z.array(z.strictObject(item)).max(24).refine(rows=>new Set(rows.map(row=>row.id)).size===rows.length),
});

export function favoriteHandler80(admin:AdminClient|null, store:SessionStore|null, enabled:()=>Promise<boolean>) {
  return async (req:AuthRequest,res:Response) => {
    res.set("Cache-Control","private, no-store");
    const parsed=request.safeParse(req.body);
    if (!parsed.success) return res.status(400).json(null);
    try {
      if (!admin || !await enabled()) return res.json(null);
      const identity=resolveUserIdentity(req);
      const {accountId:expected,...input}=parsed.data;
      const userId=identity.userId ?? (identity.telegramId
        ? await legacyGameAccount(admin.user.getSession({telegramId:identity.telegramId})) : undefined);
      if (!userId || expected!==userId) return res.status(409).json(null);
      const raw=await admin.user.getExtensionGame({userId},input);
      const answer=response.safeParse((raw as {favorites?:unknown}|null)?.favorites);
      if (!answer.success || answer.data.accountId!==userId || !await enabled() ||
          !await pluginSessionValid(req,userId,admin,store)) return res.status(409).json(null);
      return res.json(answer.data);
    } catch {return res.status(503).json(null)}
  };
}
