/**
 * PWA white-label helpers for the reiwa edge.
 *
 * Two concerns:
 *  1. `buildWebManifest(branding)` — a pure function that turns the operator
 *     branding payload into a Web App Manifest (name + theme + icons), used by
 *     the dynamic `GET /manifest.webmanifest` route so installs show the
 *     operator's brand instead of "Reiwa".
 *  2. `BrandingAssetCache` — a disk mirror for `/uploads/branding/*` so the
 *     logo/icon survives an admin-panel outage: fetch-once from the admin host,
 *     cache on disk, serve from cache thereafter. On admin-down with no cache
 *     the route falls back to the default Reiwa icon (never a broken image).
 */
import { promises as fs } from "node:fs";
import { Readable } from "node:stream";
import path from "node:path";
import type { Response as ExpressResponse } from "express";
import type { Logger } from "pino";

import { documentNamesOf, documentPreviewOf } from "./document-title.js";

// ── Default (Reiwa) PWA icons, served as static files from web/dist ──────────
const DEFAULT_ICONS = [
  { src: "/icons/icon-192x192.png", sizes: "192x192", type: "image/png" },
  { src: "/icons/icon-512x512.png", sizes: "512x512", type: "image/png" },
  {
    src: "/icons/icon-512x512.png",
    sizes: "512x512",
    type: "image/png",
    purpose: "maskable",
  },
] as const;

const DEFAULT_THEME = "#020202";

interface BrandingLike {
  readonly brandName?: string | null;
  readonly tagline?: string | null;
  readonly logoUrl?: string | null;
  readonly pwaIconUrl?: string | null;
  readonly bgPrimary?: string | null;
}

/** MIME type for a manifest icon `src` from its extension / data URI. */
function iconType(src: string): string {
  const lower = src.toLowerCase();
  if (lower.startsWith("data:")) {
    const m = /^data:([a-z0-9+.-]+\/[a-z0-9+.-]+)/i.exec(src);
    return m ? m[1] : "image/png";
  }
  if (lower.endsWith(".svg")) return "image/svg+xml";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  return "image/png";
}

/**
 * Can iOS "Add to Home Screen" decode this as an `apple-touch-icon`?
 *
 * Vectors cannot: Apple documents PNG for that slot and Safari does not render
 * an SVG there. Everything else is left alone deliberately — WebP and the rest
 * are raster formats Safari decodes elsewhere, and guessing them wrong would
 * push a worse image at the operator to fix a problem they do not have.
 */
function isRasterIcon(src: string): boolean {
  return iconType(src) !== "image/svg+xml";
}

/**
 * Build the Web App Manifest object from operator branding. Falls back to the
 * default Reiwa icons when no operator icon is configured so installability
 * never breaks. SVG / data icons declare `sizes: "any"` (vectors scale).
 */
export function buildWebManifest(branding: BrandingLike | null | undefined): Record<string, unknown> {
  const name = (branding?.brandName ?? "").trim() || "Reiwa";
  const theme = (branding?.bgPrimary ?? "").trim() || DEFAULT_THEME;
  const description = (branding?.tagline ?? "").trim() || name;
  const icon = ((branding?.pwaIconUrl ?? "").trim() || (branding?.logoUrl ?? "").trim()) || null;

  let icons: ReadonlyArray<Record<string, string>>;
  if (icon) {
    const type = iconType(icon);
    if (type === "image/svg+xml" || icon.toLowerCase().startsWith("data:")) {
      icons = [
        { src: icon, sizes: "any", type, purpose: "any" },
        { src: icon, sizes: "any", type, purpose: "maskable" },
      ];
    } else {
      icons = [
        { src: icon, sizes: "192x192", type },
        { src: icon, sizes: "512x512", type },
        { src: icon, sizes: "512x512", type, purpose: "maskable" },
      ];
    }
  } else {
    icons = DEFAULT_ICONS as ReadonlyArray<Record<string, string>>;
  }

  return {
    name,
    short_name: name,
    description,
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    theme_color: theme,
    background_color: theme,
    icons,
  };
}

/**
 * Longest operator icon URL inlined into the SPA document head.
 *
 * `pwaIconUrl` may legitimately be a base64 `data:` URI of up to 512 KB. The
 * manifest can carry one of those — it is fetched once, by the install
 * machinery. The document cannot: it would be paid twice on EVERY page load,
 * on mobile, to decorate a tab and a home-screen icon. Above this cap the
 * stock link is left alone and `branding-provider.tsx` still swaps it from
 * React after boot, which is the pre-existing behaviour for every icon.
 */
const MAX_INLINE_HEAD_ICON_LENGTH = 2_048;

const APPLE_TOUCH_ICON_TAG = /<link\b[^>]*\brel=(["'])apple-touch-icon\1[^>]*>/i;
const FAVICON_TAG = /<link\b[^>]*\brel=(["'])icon\1[^>]*>/i;
const APPLE_WEB_APP_TITLE_TAG =
  /<meta\b[^>]*\bname=(["'])apple-mobile-web-app-title\1[^>]*>/i;

/** Escape a value for an HTML double-quoted attribute. */
function escapeHtmlAttribute(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** Rewrite `tag` when the template still carries it; otherwise append to head. */
function replaceOrAppendInHead(html: string, tag: RegExp, replacement: string): string {
  // `() => replacement`, never the bare string: a STRING replacement expands
  // `$&`, "$`" and `$'`, and `replacement` is built from operator branding.
  // `escapeHtmlAttribute` cannot neutralise them — it CREATES them, since every
  // entity it writes starts with `&`, so a `$` anywhere before an escaped
  // character becomes `$&` and splices the matched tag into its own attribute
  // value. A replacer function is passed through verbatim.
  if (tag.test(html)) return html.replace(tag, () => replacement);
  const headEnd = html.indexOf("</head>");
  if (headEnd === -1) return html;
  return `${html.slice(0, headEnd)}${replacement}${html.slice(headEnd)}`;
}

/**
 * Point the icon tags baked into `web/index.html` at the operator's brand.
 *
 * WHY THE SERVER HAS TO DO THIS AT ALL. `branding-provider.tsx` already swaps
 * `apple-touch-icon`, `rel="icon"` and `apple-mobile-web-app-title` — but it
 * does so from a React effect, i.e. after the bundle has downloaded, parsed
 * and run, and after the public-config query has resolved. Every consumer that
 * reads the head from the DELIVERED BYTES rather than the live DOM therefore
 * sees "Reiwa" and `/icons/icon-192x192.png`: crawlers, social unfurlers, and
 * — the reason this exists — iOS "Add to Home Screen", which is documented
 * against `apple-touch-icon` and gives no way to observe whether it read the
 * head before or after the SPA booted. Doing it here removes the race instead
 * of betting on it.
 *
 * The dynamic manifest covers Android/Chrome installs; this covers Safari and
 * the browser tab. Both read the same `pwaIconUrl → logoUrl` fallback, so an
 * operator never gets one surface branded and the other stock.
 *
 * Pure and total: unknown branding, a missing tag or a missing `</head>` all
 * return usable HTML rather than throwing inside a document response.
 */
export function applyBrandingHead(
  html: string,
  branding: BrandingLike | null | undefined,
): string {
  // The operator brand chain, in the order every other surface reads it.
  // Oversized entries are dropped here rather than at the end, so a candidate
  // too large to inline cannot hide a usable one behind it.
  const candidates = [(branding?.pwaIconUrl ?? "").trim(), (branding?.logoUrl ?? "").trim()]
    .filter((candidate) => candidate.length > 0)
    .filter((candidate) => candidate.length <= MAX_INLINE_HEAD_ICON_LENGTH);
  // The first candidate that FITS, not the first in the raw chain. Reading it
  // from the raw chain re-created exactly what the filter above exists to
  // prevent: an oversized `pwaIconUrl` (a 512 KB data URI is a legal
  // configuration — the manifest still carries it) left `icon` null and skipped
  // this whole block, so a white-label operator whose `logoUrl` was perfectly
  // usable got served `/icons/icon-192x192.png` — Reiwa's own icon, and the
  // exact complaint this surface exists to answer.
  const icon = candidates[0] ?? null;
  // `apple-touch-icon` is not just "the icon, again for Safari": it is the ONLY
  // input iOS "Add to Home Screen" has for the home-screen icon — it does not
  // read the manifest for this, and when the link is unusable it falls back to
  // a screenshot of the page rather than to anything branded. Apple's
  // configuration guide specifies PNG there, and Safari does not decode an SVG
  // in that slot. The panel's branding upload accepts png/webp/SVG alike, so
  // "operator picked a vector" is an ordinary configuration, not an edge case,
  // and it produced a manifest and a favicon that were perfectly branded above
  // an iPhone home screen with no logo on it.
  //
  // So this slot — and only this slot — skips to the next link in the same
  // `pwaIconUrl → logoUrl` chain when the preferred one is a vector. If NOTHING
  // in the chain is raster the vector still wins: a white-label operator must
  // never be handed `/icons/icon-192x192.png`, which is Reiwa's own icon and
  // the complaint this whole surface exists to answer.
  const appleTouchIcon =
    icon === null ? null : (candidates.find(isRasterIcon) ?? icon);
  const name = (branding?.brandName ?? "").trim() || null;

  let out = html;
  if (icon !== null && appleTouchIcon !== null) {
    out = replaceOrAppendInHead(
      out,
      APPLE_TOUCH_ICON_TAG,
      `<link rel="apple-touch-icon" href="${escapeHtmlAttribute(appleTouchIcon)}" />`,
    );
    // The tab favicon keeps the operator's FIRST choice even when the line
    // above had to step past it: an SVG favicon is supported everywhere a tab
    // exists and stays crisp at every size, so the two slots legitimately
    // disagree. The stock tag carries `type="image/svg+xml"`; it is dropped
    // rather than carried over, because the operator icon is usually a PNG and
    // a lying `type` is worse than none.
    out = replaceOrAppendInHead(
      out,
      FAVICON_TAG,
      `<link rel="icon" href="${escapeHtmlAttribute(icon)}" />`,
    );
  }
  if (name !== null) {
    out = replaceOrAppendInHead(
      out,
      APPLE_WEB_APP_TITLE_TAG,
      `<meta name="apple-mobile-web-app-title" content="${escapeHtmlAttribute(name)}" />`,
    );
  }
  return out;
}

const TITLE_ELEMENT = /<title\b[^>]*>[\s\S]*?<\/title\s*>/i;
const OG_TITLE_TAG = /<meta\b[^>]*\bproperty=(["'])og:title\1[^>]*>/i;
const OG_SITE_NAME_TAG = /<meta\b[^>]*\bproperty=(["'])og:site_name\1[^>]*>/i;
const OG_DESCRIPTION_TAG = /<meta\b[^>]*\bproperty=(["'])og:description\1[^>]*>/i;
const OG_IMAGE_TAG = /<meta\b[^>]*\bproperty=(["'])og:image\1[^>]*>/i;
const TWITTER_CARD_TAG = /<meta\b[^>]*\bname=(["'])twitter:card\1[^>]*>/i;
const TWITTER_TITLE_TAG = /<meta\b[^>]*\bname=(["'])twitter:title\1[^>]*>/i;
const TWITTER_DESCRIPTION_TAG = /<meta\b[^>]*\bname=(["'])twitter:description\1[^>]*>/i;
const TWITTER_IMAGE_TAG = /<meta\b[^>]*\bname=(["'])twitter:image\1[^>]*>/i;

/** `origin` + a same-origin path, or the absolute url unchanged. */
function absolutePreviewImage(image: string, origin: string | null | undefined): string | null {
  if (/^https?:\/\//i.test(image)) return image;
  const base = (origin ?? "").trim().replace(/\/+$/, "");
  // No known address: an unfurler needs an absolute url, and a guess would be
  // worse than no picture at all.
  if (base.length === 0 || !/^https?:\/\//i.test(base)) return null;
  return `${base}${image.startsWith("/") ? "" : "/"}${image}`;
}

/**
 * Write the operator's name — and, when they set them, their slogan and icon —
 * into the document's title and link-preview tags: `<title>`, `og:title`,
 * `og:site_name`, `og:description`, `og:image`, and the `twitter:*` mirror with
 * the `twitter:card` it needs. Which value goes where, and why the server has to
 * do it at all, is in `document-title.ts`.
 *
 * `publicConfig` is the whole public-config body — the tab title reads
 * `platformBranding` as well as `branding`. `origin` is the cabinet's own public
 * address (`REIWA_DOMAIN`); it turns the operator's stored `/uploads/branding/…`
 * icon into the absolute url `og:image` requires, and without it a relative icon
 * is simply not written.
 *
 * With nothing of the operator's own the input comes back untouched: the
 * build's `<title>Reiwa</title>` and no preview tags, exactly as before.
 * Values are HTML-escaped, and every write goes through
 * `replaceOrAppendInHead`, whose replacer function keeps a `$` in a name from
 * expanding.
 */
export function applyDocumentTitle(
  html: string,
  publicConfig: unknown,
  origin?: string | null,
): string {
  const names = documentNamesOf(publicConfig);
  const preview = documentPreviewOf(publicConfig);
  const image = preview.image === null ? null : absolutePreviewImage(preview.image, origin);
  if (names === null && preview.description === null && image === null) return html;
  let out = html;
  if (names !== null) {
    const title = escapeHtmlAttribute(names.title);
    const siteName = escapeHtmlAttribute(names.siteName);
    out = replaceOrAppendInHead(out, TITLE_ELEMENT, `<title>${title}</title>`);
    out = replaceOrAppendInHead(out, OG_TITLE_TAG, `<meta property="og:title" content="${title}" />`);
    out = replaceOrAppendInHead(out, OG_SITE_NAME_TAG, `<meta property="og:site_name" content="${siteName}" />`);
    out = replaceOrAppendInHead(out, TWITTER_TITLE_TAG, `<meta name="twitter:title" content="${title}" />`);
  }
  if (preview.description !== null) {
    const description = escapeHtmlAttribute(preview.description);
    out = replaceOrAppendInHead(
      out,
      OG_DESCRIPTION_TAG,
      `<meta property="og:description" content="${description}" />`,
    );
    out = replaceOrAppendInHead(
      out,
      TWITTER_DESCRIPTION_TAG,
      `<meta name="twitter:description" content="${description}" />`,
    );
  }
  if (image !== null) {
    const src = escapeHtmlAttribute(image);
    out = replaceOrAppendInHead(out, OG_IMAGE_TAG, `<meta property="og:image" content="${src}" />`);
    out = replaceOrAppendInHead(
      out,
      TWITTER_IMAGE_TAG,
      `<meta name="twitter:image" content="${src}" />`,
    );
  }
  // A card the template already declares is its own business; none is added
  // over it. A picture is worth the large card, so it is the one that asks for
  // one.
  if (!TWITTER_CARD_TAG.test(out)) {
    const card = image === null ? "summary" : "summary_large_image";
    out = replaceOrAppendInHead(
      out,
      TWITTER_CARD_TAG,
      `<meta name="twitter:card" content="${card}" />`,
    );
  }
  return out;
}

const CONTENT_TYPE_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
};

/** Bare-filename guard shared by the proxy + cache (no traversal). */
export function isSafeBrandingFile(file: string): boolean {
  return (
    /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(file) &&
    !file.includes("..")
  );
}

/**
 * How long a mirrored file nobody asks for is kept. The panel names every
 * upload afresh, so a replaced logo is never asked for again; a month is far
 * past any browser's `max-age` on it.
 */
export const BRANDING_ASSET_UNUSED_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * A served file's timestamp is renewed at most this often: once a day is
 * enough for a 30-day horizon, and it keeps a busy logo from costing a disk
 * write per request.
 */
const TOUCH_INTERVAL_MS = 24 * 60 * 60 * 1000;

/**
 * Disk-backed mirror of admin-hosted `/uploads/branding/*` assets. Survives an
 * admin outage once an asset has been fetched at least once.
 *
 * Nothing wipes it on a branding save any more (W8 report D7): upload names are
 * unique, so a new logo is a new file. Instead a file's timestamp says when it
 * was last served, and `prune()` removes the ones nobody asked for in
 * `BRANDING_ASSET_UNUSED_TTL_MS`.
 */
export class BrandingAssetCache {
  private readonly dir: string;
  private ensured = false;

  constructor(dir?: string) {
    this.dir =
      dir ??
      process.env["BRANDING_CACHE_DIR"] ??
      path.join(process.cwd(), ".cache", "branding");
  }

  private async ensureDir(): Promise<void> {
    if (this.ensured) return;
    await fs.mkdir(this.dir, { recursive: true });
    this.ensured = true;
  }

  /**
   * Remove the mirrored files not served for `maxAgeMs`. Best-effort: a file
   * that cannot be read or removed is left for the next pass. Answers how many
   * were removed.
   */
  public async prune(maxAgeMs: number = BRANDING_ASSET_UNUSED_TTL_MS, now: number = Date.now()): Promise<number> {
    let names: string[];
    try {
      names = await fs.readdir(this.dir);
    } catch {
      return 0;
    }
    let removed = 0;
    for (const name of names) {
      if (!isSafeBrandingFile(name)) continue;
      const file = path.join(this.dir, name);
      try {
        const stat = await fs.stat(file);
        if (!stat.isFile() || now - stat.mtimeMs < maxAgeMs) continue;
        await fs.rm(file, { force: true });
        removed += 1;
      } catch {
        // Gone already, or not ours to remove: the next pass looks again.
      }
    }
    return removed;
  }

  /** Mark a file served, at most once a day (see `TOUCH_INTERVAL_MS`). */
  private async touch(file: string): Promise<void> {
    try {
      const stat = await fs.stat(file);
      const now = Date.now();
      if (now - stat.mtimeMs < TOUCH_INTERVAL_MS) return;
      const at = new Date(now);
      await fs.utimes(file, at, at);
    } catch {
      // A read-only mount keeps the file; it just ages out a month after its fetch.
    }
  }

  /**
   * Resolve a branding asset: cache → fetch-once from admin → cache. Returns
   * `null` when the file is invalid, or unavailable both in cache and upstream
   * (the caller then serves the default icon).
   */
  public async resolve(input: {
    readonly file: string;
    readonly adminBaseUrl: string | null;
    readonly logger?: Logger;
  }): Promise<{ buffer: Buffer; contentType: string } | null> {
    const { file, adminBaseUrl, logger } = input;
    if (!isSafeBrandingFile(file)) return null;

    const ext = path.extname(file).toLowerCase();
    const contentType = CONTENT_TYPE_BY_EXT[ext] ?? "application/octet-stream";
    const cachePath = path.join(this.dir, file);

    // 1. Serve from disk cache when present.
    try {
      const buffer = await fs.readFile(cachePath);
      void this.touch(cachePath);
      return { buffer, contentType };
    } catch {
      /* not cached yet — fall through to fetch */
    }

    // 2. Fetch once from the admin host, then cache.
    if (!adminBaseUrl) return null;
    try {
      const upstream = await fetch(`${adminBaseUrl}/uploads/branding/${file}`);
      if (!upstream.ok || !upstream.body) return null;
      const buffer = Buffer.from(await upstream.arrayBuffer());
      await this.ensureDir();
      await fs.writeFile(cachePath, buffer, { mode: 0o644 }).catch((): void => undefined);
      const upstreamType = upstream.headers.get("content-type");
      return { buffer, contentType: upstreamType ?? contentType };
    } catch (err) {
      logger?.debug?.({ err, file }, "branding asset fetch failed");
      return null;
    }
  }
}

// ── Process-wide singleton (shared by the proxy route + the daily prune) ─────
let singleton: BrandingAssetCache | null = null;

export function getBrandingAssetCache(): BrandingAssetCache {
  if (singleton === null) singleton = new BrandingAssetCache();
  return singleton;
}

/** Remove the mirrored files nobody asked for in 30 days (`api/main.ts`, daily). */
export async function pruneBrandingAssetCache(): Promise<number> {
  return getBrandingAssetCache().prune();
}

const CLIP_CONTENT_TYPE_BY_EXT: Record<string, string> = { ".mp4": "video/mp4", ".webm": "video/webm" };
const RELAYED_CLIP_HEADERS = ["content-type", "content-length", "content-range", "accept-ranges", "etag", "last-modified"];

export function isBrandingClip(file: string): boolean {
  return path.extname(file).toLowerCase() in CLIP_CONTENT_TYPE_BY_EXT;
}

export async function relayBrandingClip(input: {
  readonly file: string;
  readonly adminBaseUrl: string | null;
  readonly range: string | undefined;
  readonly res: ExpressResponse;
  readonly logger?: Logger;
}): Promise<void> {
  if (input.adminBaseUrl === null) {
    input.res.status(404).end();
    return;
  }
  let upstream: globalThis.Response;
  try {
    upstream = await fetch(`${input.adminBaseUrl}/uploads/branding/${input.file}`, {
      headers: input.range ? { Range: input.range } : {},
    });
  } catch (err: unknown) {
    input.logger?.warn({ err, file: input.file }, "branding clip relay failed");
    input.res.status(502).end();
    return;
  }
  if (upstream.status !== 200 && upstream.status !== 206) {
    input.res.status(upstream.status === 416 ? 416 : 404).end();
    return;
  }
  input.res.status(upstream.status);
  for (const name of RELAYED_CLIP_HEADERS) {
    const value = upstream.headers.get(name);
    if (value) input.res.setHeader(name, value);
  }
  if (!upstream.headers.get("content-type")) {
    input.res.setHeader("Content-Type", CLIP_CONTENT_TYPE_BY_EXT[path.extname(input.file).toLowerCase()] ?? "video/mp4");
  }
  input.res.setHeader("Cache-Control", "public, max-age=86400");
  if (upstream.body === null) {
    input.res.end();
    return;
  }
  Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]).pipe(input.res);
}
