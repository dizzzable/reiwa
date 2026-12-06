/**
 * `/uploads/broadcast/:file` — a broadcast's picture, GIF or clip, relayed from
 * the panel onto this origin (panel completeness C3).
 *
 * The panel keeps a copy of every file an operator uploads for a broadcast and
 * names it in the cabinet feed row as `/uploads/broadcast/<file>`. The SPA is a
 * different origin from the panel, so it asks for that path HERE, the same way
 * the icons and emoji are relayed — except that a clip needs byte ranges
 * (a `<video>` seeks with `Range` requests), so this streams with the Range
 * header passed through, like the branding clip relay, instead of buffering.
 *
 * The letters use the same address on the cabinet's public domain, so the
 * admin domain never appears in a customer's inbox.
 *
 * Only the file names the panel writes (`<hex>.<ext>`, one of the formats its
 * header check accepts) are relayed; anything else is a 404 without a request.
 */
import path from "node:path";
import { Readable } from "node:stream";
import type { Response as ExpressResponse } from "express";
import type { Logger } from "pino";

import { applyUploadRelayHeaders } from "./upload-relay-headers.js";

/** The formats the panel keeps a copy of (its `detectMediaMimeType`), by extension. */
export const BROADCAST_MEDIA_CONTENT_TYPE_BY_EXT: Readonly<Record<string, string>> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".avif": "image/avif",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".ogv": "video/ogg",
};

const RELAYED_HEADERS = ["content-type", "content-length", "content-range", "accept-ranges", "etag", "last-modified"];

/** One safe file name with a relayed extension; no traversal, no other directory. */
export function isSafeBroadcastMediaFile(file: string): boolean {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,254}$/.test(file) || file.includes("..")) return false;
  return Object.prototype.hasOwnProperty.call(BROADCAST_MEDIA_CONTENT_TYPE_BY_EXT, path.extname(file).toLowerCase());
}

export async function relayBroadcastMedia(input: {
  readonly file: string;
  readonly adminBaseUrl: string | null;
  readonly range: string | undefined;
  readonly res: ExpressResponse;
  readonly logger?: Logger;
  /** Injected by the tests; the global `fetch` otherwise. */
  readonly fetchImpl?: typeof fetch;
}): Promise<void> {
  if (input.adminBaseUrl === null || !isSafeBroadcastMediaFile(input.file)) {
    input.res.status(404).end();
    return;
  }
  const fetchImpl = input.fetchImpl ?? fetch;
  let upstream: globalThis.Response;
  try {
    upstream = await fetchImpl(`${input.adminBaseUrl}/uploads/broadcast/${input.file}`, {
      headers: input.range ? { Range: input.range } : {},
    });
  } catch (err: unknown) {
    input.logger?.warn({ err, file: input.file }, "broadcast media relay failed");
    input.res.status(502).end();
    return;
  }
  if (upstream.status !== 200 && upstream.status !== 206) {
    input.res.status(upstream.status === 416 ? 416 : 404).end();
    return;
  }
  input.res.status(upstream.status);
  for (const name of RELAYED_HEADERS) {
    const value = upstream.headers.get(name);
    if (value) input.res.setHeader(name, value);
  }
  // The panel's static route decides the type by extension; the relay pins the
  // one this extension means, so an upstream oddity cannot turn an image into
  // a document.
  input.res.setHeader(
    "Content-Type",
    BROADCAST_MEDIA_CONTENT_TYPE_BY_EXT[path.extname(input.file).toLowerCase()] ?? "application/octet-stream",
  );
  input.res.setHeader("Cache-Control", "public, max-age=86400");
  applyUploadRelayHeaders(input.res, input.file);
  if (upstream.body === null) {
    input.res.end();
    return;
  }
  Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]).pipe(input.res);
}
