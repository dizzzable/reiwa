import type { Request, Response } from "express";
import { z } from "zod";
import type { AdminClient } from "../../lib/admin-client.js";
import { hasUserIdentity, resolveUserIdentity } from "../middleware/user-identity.js";
import { entrySlots, sectionSlots } from "./profile-notices.js";
import { fontAsset, imageAsset } from "./studio.js";

const revision = z.string().regex(/^[1-9][0-9]{0,9}$/).transform(Number).pipe(z.int32().positive());
const guest = z.strictObject({
  slot: z.enum(entrySlots), sha256: z.hash("sha256"), revision, path: imageAsset,
});
const member = z.strictObject({
  slot: z.enum([...sectionSlots, "cabinet.tabs"]), id: z.uuid(), revision,
  path: z.union([imageAsset, fontAsset]),
});
const max = 8 * 1024 * 1024;
const payload = z.strictObject({
  mime: z.enum(["image/png", "image/jpeg", "image/webp", "font/woff2"]),
  base64: z.string().min(4).max(4 * Math.ceil(max / 3)),
});

// The browser supplies a scoped name only. The signed panel request always
// resolves the current installation, scope and audience, even for known hashes.
export function extensionAsset(
  client: AdminClient | null,
  enabled: () => Promise<boolean>,
  anonymous: boolean,
) {
  return async (req: Request, res: Response) => {
    res.set({
      "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin", "Content-Security-Policy": "default-src 'none'; sandbox",
    });
    const parsed = (anonymous ? guest : member).safeParse(req.query);
    const missing = () => res.status(404).end();
    if (!client || !parsed.success || (!anonymous && !hasUserIdentity(req))) return missing();
    const { path } = parsed.data;
    const mime = path.endsWith(".woff2") ? "font/woff2" : path.endsWith(".png") ? "image/png"
      : path.endsWith(".webp") ? "image/webp" : "image/jpeg";
    try {
      if (!await enabled()) return missing();
      const raw = await client.user.getExtensionAsset(parsed.data, anonymous ? undefined : resolveUserIdentity(req));
      const result = payload.safeParse(raw);
      if (!result.success || result.data.mime !== mime) return missing();
      const { base64 } = result.data;
      const bytes = Buffer.from(base64, "base64");
      if (bytes.length > (mime === "font/woff2" ? 1024 * 1024 : max) ||
          bytes.toString("base64") !== base64) return missing();
      // The registry has already validated image dimensions and package
      // integrity. Also reject an unexpected or mislabelled upstream body.
      const signature = bytes.toString("latin1", 0, 12);
      if (mime === "image/png" ? !signature.startsWith("\x89PNG\r\n\x1a\n")
        : mime === "image/jpeg" ? !signature.startsWith("\xff\xd8\xff")
        : mime === "image/webp" ? !signature.startsWith("RIFF") || !signature.endsWith("WEBP")
        : !signature.startsWith("wOF2")) return missing();
      return res.set("Content-Type", mime).send(bytes);
    } catch { return missing(); }
  };
}
