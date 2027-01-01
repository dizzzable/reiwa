import { z } from "zod/v4";
import type { AdminClient } from "../../lib/admin-client.js";
import type { SessionStore } from "../../lib/session-store.js";
import type { AuthRequest } from "../middleware/session.js";
import { resolveUserIdentity } from "../middleware/user-identity.js";
import { legacyGameAccount } from "./game35.js";
import { pluginSessionValid } from "./platform50.js";
import type { Response } from "express";

import { formsReply80, formAction80 } from "./forms80.js";
const accountId = z.string().min(1).max(96);
const request = formAction80.extend({ accountId });
export function formsHandler80(
  admin: AdminClient | null,
  store: SessionStore | null,
  enabled: (workflow: boolean) => Promise<boolean>,
) {
  return async (req: AuthRequest, res: Response) => {
    res.set("Cache-Control", "private, no-store");
    const parsed = request.safeParse(req.body);
    if (!parsed.success) return res.status(400).json(null);
    try {
      const cmd = parsed.data.command;
      const workflow = cmd.type === "receipt" || (cmd.type === "submit" && !!cmd.replaces);
      if (!admin || !(await enabled(workflow))) return res.json(null);
      const identity = resolveUserIdentity(req);
      const { accountId: expected, ...input } = parsed.data;
      const userId =
        identity.userId ??
        (identity.telegramId
          ? await legacyGameAccount(admin.user.getSession({ telegramId: identity.telegramId }))
          : undefined);
      if (!userId || expected !== userId) return res.status(409).json(null);
      if (!(await pluginSessionValid(req, userId, admin, store))) return res.status(409).json(null);
      const raw = await admin.user.getExtensionGame({ userId }, input);
      const answer = formsReply80.safeParse((raw as { forms?: unknown } | null)?.forms);
      if (
        !answer.success ||
        answer.data.id !== input.id ||
        answer.data.revision !== input.revision ||
        answer.data.sequence !== input.sequence ||
        answer.data.accountId !== userId ||
        !(await enabled(workflow || !!answer.data.workflow)) ||
        !(await pluginSessionValid(req, userId, admin, store))
      )
        return res.status(409).json(null);
      return res.json(answer.data);
    } catch {
      return res.status(503).json(null);
    }
  };
}
