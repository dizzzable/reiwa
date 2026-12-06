/**
 * Per-screen banner rendering for dynamic sub-screens.
 *
 * The dynamic-screen handler renders an operator-configured screen in
 * response to a `screen:<shortId>` callback. Historically it edited the
 * text in place (`editOrReply`), which silently dropped any banner — you
 * can't turn a text message into a photo with `editMessageText`.
 *
 * This module closes that gap. It resolves the media a screen should
 * show (the screen's own photo, video or GIF, or — when the operator
 * enabled "one banner for all screens" — the global bot banner) and
 * renders the screen with the cheapest Telegram primitive that works for
 * the current message type:
 *
 *   • media + current message already a photo / video / GIF →
 *     `editMessageMedia` (swap media + caption + keyboard in place, no
 *     flicker; Telegram swaps across these three kinds).
 *   • media + current message is text → delete + `sendPhoto` /
 *     `sendVideo` / `sendAnimation` (Telegram can't morph a text message
 *     into a media one).
 *
 * Which kind a screen's media is comes from what the panel stores
 * (`BotFlowScreen.mediaType`): its screen upload sniffs the bytes and saves
 * png / jpeg / webp as PHOTO, GIF as ANIMATION and mp4 / webm / avi as VIDEO.
 * DOCUMENT exists in the enum, but no panel form can store it, so such a
 * screen keeps the plain text render.
 *
 * When no banner is desired the caller keeps its plain `editOrReply`
 * text path (so a screen reached from the welcome photo just edits the
 * caption instead of flickering through a delete+resend).
 *
 * Banner bytes are resolved through the shared `banner-resolver`
 * (file_id / absolute URL pass through; relative `/uploads/...` are
 * fetched from rezeis and re-uploaded). Resolved Telegram `file_id`s are
 * cached per source so repeated navigation doesn't re-download.
 */
import { InputMediaBuilder, type Context, type InlineKeyboard } from 'grammy';
import type { InputMediaAnimation, InputMediaPhoto, InputMediaVideo } from 'grammy/types';

import type {
  BotScreen,
  BotVisualConfig,
  TgEntity,
} from '../../infrastructure/bot-config/types.js';
import { resolveBannerSource, type BannerPhotoSource } from './banner-resolver.js';
import { editOrReply, isUneditableMessageError } from './edit-message.js';
import type { PageDeps } from './types.js';

const TELEGRAM_CAPTION_MAX = 1024;

/**
 * Ceiling on a screen's video / GIF fetched from the panel. The panel takes
 * screen media up to 20 MB (`admin-bot-flow.controller.ts` upload limit);
 * Telegram takes up to 50 MB through `sendVideo` / `sendAnimation`. Photos
 * keep the resolver's own photo cap.
 */
const SCREEN_CLIP_MAX_BYTES = 20 * 1024 * 1024;

/** The media kinds a screen renders as a real Telegram media message. */
export type ScreenMediaKind = 'photo' | 'video' | 'animation';

/** A screen's media reference and the Telegram kind it is sent as. */
export interface ScreenMedia {
  readonly ref: string;
  readonly kind: ScreenMediaKind;
}

export interface ScreenBannerDeps {
  readonly rezeisAdminUrl: string | null;
  readonly logger?: { warn: (obj: unknown, msg: string) => void };
  /**
   * Persist a Telegram-resolved `file_id` for a screen's OWN banner (photo,
   * video or GIF) into the durable last-known-good snapshot, so after a reboot
   * the first send re-uses the `file_id` instead of re-fetching the bytes from
   * rezeis (which would fail while the admin host is down). No-op in tests /
   * when omitted.
   */
  readonly rememberScreenBannerFileId?: (shortId: string, mediaUrl: string, fileId: string) => void;
  /**
   * Throw, rather than log, when Telegram will not swap THIS media message
   * (`isUneditableMessageError`: gone, no longer editable) — for a caller that
   * sends the screen as a new message instead (`showMainMenu`). Every other
   * caller keeps the logged, silent failure.
   */
  readonly throwUneditable?: boolean;
}

/**
 * The Telegram kind a screen's OWN media is sent as, or `null` when it keeps
 * the text render (no media, or a DOCUMENT no panel form can store).
 *
 * A PHOTO whose stored URL is a `.gif` is sent as an animation: «Карта бота»
 * sets a screen's banner from the banner library, which takes GIFs and names
 * each file by its sniffed type, and its graph editor saved every library
 * banner as PHOTO. `sendPhoto` would show such a GIF as a still frame.
 */
export function screenMediaKind(screen: BotScreen | null): ScreenMediaKind | null {
  if (screen === null) return null;
  switch (screen.mediaType) {
    case 'photo':
      return isGifUrl(screen.mediaUrl) ? 'animation' : 'photo';
    case 'video':
      return 'video';
    case 'animation':
      return 'animation';
    default:
      return null;
  }
}

function isGifUrl(url: string | null): boolean {
  if (url === null) return false;
  const path = url.trim().split(/[?#]/, 1)[0] ?? '';
  return /\.gif$/i.test(path);
}

/**
 * Resolve the media a screen should display: its own photo / video / GIF
 * first, then the global banner when "apply to all" is enabled (always a
 * photo — `/start` sends that banner with `sendPhoto`, and a screen must show
 * it the same way), else `null`.
 */
export function resolveScreenMedia(
  screen: BotScreen | null,
  visual: BotVisualConfig,
): ScreenMedia | null {
  const kind = screenMediaKind(screen);
  if (screen !== null && kind !== null) {
    const fileId = (screen.mediaFileId ?? '').trim();
    if (fileId.length > 0) return { ref: fileId, kind };
    const url = (screen.mediaUrl ?? '').trim();
    if (url.length > 0) return { ref: url, kind };
  }
  if (visual.bannerApplyAll === true) {
    const globalFileId = (visual.bannerFileId ?? '').trim();
    if (globalFileId.length > 0) return { ref: globalFileId, kind: 'photo' };
    const globalUrl = (visual.bannerUrl ?? '').trim();
    if (globalUrl.length > 0) return { ref: globalUrl, kind: 'photo' };
  }
  return null;
}

/**
 * The raw banner reference a screen should display — `resolveScreenMedia`
 * without the kind.
 */
export function resolveScreenBannerRef(
  screen: BotScreen | null,
  visual: BotVisualConfig,
): string | null {
  return resolveScreenMedia(screen, visual)?.ref ?? null;
}

// Cache resolved Telegram file_ids per banner reference so repeated
// navigation between banner screens doesn't re-download / re-upload. Keyed by
// kind + reference: a file_id only works with the send method of its kind.
const screenBannerFileIdCache = new Map<string, string>();

function cacheKey(kind: ScreenMediaKind, ref: string): string {
  return `${kind}:${ref}`;
}

function truncateCaption(
  text: string,
  entities: readonly TgEntity[] | undefined,
): { caption: string; caption_entities: TgEntity[] | undefined } {
  if (text.length <= TELEGRAM_CAPTION_MAX) {
    return {
      caption: text,
      caption_entities: entities && entities.length > 0 ? [...entities] : undefined,
    };
  }
  const caption = text.slice(0, TELEGRAM_CAPTION_MAX - 3) + '...';
  const filtered = entities
    ? entities.filter((e) => e.offset + e.length <= TELEGRAM_CAPTION_MAX - 3)
    : undefined;
  return {
    caption,
    caption_entities: filtered && filtered.length > 0 ? [...filtered] : undefined,
  };
}

/**
 * The file_id Telegram gave the media of a sent / edited message: the largest
 * size of a photo, the `video` of a video, the `animation` of a GIF (a GIF
 * sent with `sendAnimation` comes back as an animation).
 */
function sentFileId(kind: ScreenMediaKind, sent: unknown): string | undefined {
  if (kind === 'photo') {
    const photo = (sent as { photo?: Array<{ file_id?: string }> } | undefined)?.photo;
    return Array.isArray(photo) && photo.length > 0 ? photo[photo.length - 1]?.file_id : undefined;
  }
  const media = (sent as Partial<Record<ScreenMediaKind, { file_id?: string }>> | undefined)?.[kind];
  return media?.file_id;
}

function rememberFileId(
  ref: string | null,
  kind: ScreenMediaKind,
  sent: unknown,
): string | undefined {
  const fileId = sentFileId(kind, sent);
  if (typeof fileId === 'string' && fileId.length > 0) {
    // A pre-resolved source (e.g. the bundled default banner) has no ref key —
    // return the file_id for durable stamping but don't populate the ref cache.
    if (ref !== null) {
      if (screenBannerFileIdCache.size > 32) screenBannerFileIdCache.clear();
      screenBannerFileIdCache.set(cacheKey(kind, ref), fileId);
    }
    return fileId;
  }
  return undefined;
}

/** Turn a banner reference into a Telegram-sendable source (file_id / URL / InputFile). */
async function resolveSource(
  ref: string,
  kind: ScreenMediaKind,
  deps: ScreenBannerDeps,
): Promise<BannerPhotoSource | null> {
  const cached = screenBannerFileIdCache.get(cacheKey(kind, ref));
  if (cached !== undefined) return cached;
  return resolveBannerSource(ref, {
    rezeisAdminUrl: deps.rezeisAdminUrl,
    logger: deps.logger,
    ...(kind === 'photo' ? {} : { maxBytes: SCREEN_CLIP_MAX_BYTES }),
  });
}

/** The caption half of a media message, with either a parse mode or entities. */
interface MediaCaption {
  readonly caption: string;
  readonly parse_mode?: 'HTML';
  readonly caption_entities?: TgEntity[];
}

/** `InputMedia` of the screen's kind, for `editMessageMedia`. */
function inputMedia(
  kind: ScreenMediaKind,
  source: BannerPhotoSource,
  caption: MediaCaption,
): InputMediaPhoto | InputMediaVideo | InputMediaAnimation {
  switch (kind) {
    case 'video':
      // Streaming lets the user start the clip before it has fully downloaded.
      return InputMediaBuilder.video(source, { ...caption, supports_streaming: true });
    case 'animation':
      return InputMediaBuilder.animation(source, caption);
    case 'photo':
    default:
      return InputMediaBuilder.photo(source, caption);
  }
}

/** Send the screen's media as a NEW message with the method of its kind. */
function sendMedia(
  ctx: Context,
  chatId: number,
  kind: ScreenMediaKind,
  source: BannerPhotoSource,
  other: MediaCaption & { readonly reply_markup?: InlineKeyboard },
): Promise<unknown> {
  switch (kind) {
    case 'video':
      return ctx.api.sendVideo(chatId, source, { ...other, supports_streaming: true });
    case 'animation':
      return ctx.api.sendAnimation(chatId, source, other);
    case 'photo':
    default:
      return ctx.api.sendPhoto(chatId, source, other);
  }
}

const SEND_METHOD: Readonly<Record<ScreenMediaKind, string>> = {
  photo: 'sendPhoto',
  video: 'sendVideo',
  animation: 'sendAnimation',
};

export interface RenderScreenOptions {
  readonly text: string;
  readonly entities?: readonly TgEntity[];
  readonly replyMarkup?: InlineKeyboard;
  readonly bannerRef: string | null;
  /**
   * How the banner is sent: a photo (the default — the global and welcome
   * banners are always photos), a video or a GIF animation (a screen's own
   * media, `resolveScreenMedia`).
   */
  readonly mediaKind?: ScreenMediaKind;
  /**
   * The screen's shortId + its OWN media `mediaUrl` (when the banner is the
   * screen's own media, not the global one). When both are set and the sent
   * banner resolved from this URL, the resulting Telegram `file_id` is stamped
   * into the durable snapshot so it survives a reboot.
   */
  readonly screenShortId?: string;
  readonly ownBannerUrl?: string | null;
  /**
   * A pre-resolved Telegram-sendable source (URL / file_id / `InputFile`).
   * When set, it's used verbatim and `bannerRef` resolution is skipped — this
   * is how the welcome/main screen restores its BUNDLED default banner (a local
   * `assets/banners/...` file that isn't expressible as a `bannerRef` string).
   */
  readonly bannerSource?: BannerPhotoSource;
  /**
   * When `'HTML'`, the caption is sent with `parse_mode: 'HTML'` (and no
   * `caption_entities` — Telegram forbids combining the two). Used by
   * screens whose operator-chosen `parseMode` is HTML. On a Telegram parse
   * error (e.g. a stray `<` in legacy copy) we transparently retry without
   * a parse mode so a delivery is never lost.
   */
  readonly parseMode?: 'HTML';
}

/** True for the Telegram "can't parse entities" 400 family. */
function isParseError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /can't parse|parse entities|unsupported start tag|unclosed|tag .* mismatch|byte offset/i.test(
    msg,
  );
}

/**
 * The media kind of the message the pressed button sits under — the kinds
 * `editMessageMedia` can swap between — or `null` for a text message (or any
 * other kind, which is deleted and sent anew like text).
 */
function liveMediaKind(ctx: Context): ScreenMediaKind | null {
  const msg = ctx.callbackQuery?.message as
    | { photo?: unknown; video?: unknown; animation?: unknown }
    | undefined;
  if (msg === undefined) return null;
  // A GIF message carries `document` and `animation`, never `photo` / `video`.
  if (msg.animation != null) return 'animation';
  if (msg.video != null) return 'video';
  if (Array.isArray(msg.photo) && msg.photo.length > 0) return 'photo';
  return null;
}

/**
 * Render a screen with its banner. Returns `true` when this helper took
 * the render; `false` when the caller should fall back to its plain
 * `editOrReply` text path (no banner desired, or the banner couldn't be
 * resolved — e.g. admin host unreachable).
 */
export async function renderScreenWithBanner(
  ctx: Context,
  options: RenderScreenOptions,
  deps: ScreenBannerDeps,
): Promise<boolean> {
  const { text, entities, replyMarkup, bannerRef, parseMode, screenShortId, ownBannerUrl, bannerSource } = options;
  const kind: ScreenMediaKind = options.mediaKind ?? 'photo';
  if (bannerRef === null && bannerSource === undefined) return false;

  const source = bannerSource ?? (bannerRef !== null ? await resolveSource(bannerRef, kind, deps) : null);
  if (source === null) return false;

  // Persist the resolved Telegram file_id for the screen's OWN banner so a
  // reboot re-uses it instead of re-fetching from rezeis (only when the banner
  // is the screen's own media URL — never for the shared global banner).
  const stampDurable = (fileId: string | undefined): void => {
    if (
      fileId !== undefined &&
      screenShortId !== undefined &&
      typeof ownBannerUrl === 'string' &&
      ownBannerUrl.length > 0 &&
      bannerRef === ownBannerUrl
    ) {
      deps.rememberScreenBannerFileId?.(screenShortId, ownBannerUrl, fileId);
    }
  };
  const remember = (sent: unknown): void => {
    if (typeof source !== 'string') stampDurable(rememberFileId(bannerRef, kind, sent));
  };

  const html = parseMode === 'HTML';
  // HTML captions are sent as-is (truncating could split a tag); the entity
  // path keeps its 1024-char clamp.
  const { caption, caption_entities } = html
    ? { caption: text, caption_entities: undefined }
    : truncateCaption(text, entities);
  const styled: MediaCaption = html ? { caption, parse_mode: 'HTML' } : { caption, caption_entities };

  if (liveMediaKind(ctx) !== null) {
    // Media → media: swap the media in place (no flicker), across kinds too.
    try {
      const edited = await ctx.editMessageMedia(inputMedia(kind, source, styled), {
        reply_markup: replyMarkup,
      });
      remember(edited);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (html && isParseError(err)) {
        // Stray markup in a legacy HTML screen — retry the swap as a plain
        // caption so the banner still renders.
        try {
          const edited = await ctx.editMessageMedia(inputMedia(kind, source, { caption }), {
            reply_markup: replyMarkup,
          });
          remember(edited);
        } catch (retryErr: unknown) {
          deps.logger?.warn({ err: retryErr, bannerRef }, 'screen-banner: editMessageMedia retry failed');
        }
      } else if (deps.throwUneditable === true && isUneditableMessageError(err)) {
        throw err;
      } else if (!msg.includes('message is not modified')) {
        deps.logger?.warn({ err, bannerRef }, 'screen-banner: editMessageMedia failed');
      }
    }
    return true;
  }

  // Text → media: Telegram can't morph a text message, so delete + resend.
  const chatId = ctx.chat?.id;
  if (chatId === undefined) return false;
  await ctx.deleteMessage().catch(() => undefined);
  try {
    const sent = await sendMedia(ctx, chatId, kind, source, { ...styled, reply_markup: replyMarkup });
    remember(sent);
  } catch (err: unknown) {
    if (html && isParseError(err)) {
      // Stray markup — resend the media with a plain caption.
      try {
        const sent = await sendMedia(ctx, chatId, kind, source, { caption, reply_markup: replyMarkup });
        remember(sent);
        return true;
      } catch {
        /* fall through to the plain-text safety net below */
      }
    }
    deps.logger?.warn({ err, bannerRef }, `screen-banner: ${SEND_METHOD[kind]} failed`);
    // Never strand the user — fall back to a plain text message.
    await ctx.api
      .sendMessage(chatId, text, {
        parse_mode: html ? 'HTML' : undefined,
        entities: !html && entities && entities.length > 0 ? [...entities] : undefined,
        reply_markup: replyMarkup,
      })
      .catch(() =>
        // Last resort: drop the parse mode entirely.
        html
          ? ctx.api.sendMessage(chatId, text, { reply_markup: replyMarkup }).catch(() => undefined)
          : undefined,
      );
  }
  return true;
}

/**
 * Render an operator-configured named screen (invite / rules / help) with its
 * per-screen banner, correctly transitioning from whatever banner the previous
 * message carried: a screen's own photo, video or GIF (or the global banner
 * when "one banner for all screens" is on) is rendered as a real media
 * message, and a screen with no banner deletes+resends as text when the live
 * message is a stale media message (so another screen's banner never lingers),
 * else keeps the flicker-free edit.
 *
 * `overrideScreen` is the operator's screen (from `findScreenByName`) or `null`
 * when the operator hasn't customised it — in which case only the global banner
 * can apply.
 */
export async function renderScreenOrEdit(
  ctx: Context,
  deps: Pick<PageDeps, 'urls' | 'logger' | 'rememberScreenBannerFileId'>,
  visual: BotVisualConfig,
  options: {
    readonly overrideScreen: BotScreen | null;
    readonly text: string;
    readonly entities?: readonly TgEntity[];
    readonly parseMode?: 'HTML';
    readonly replyMarkup?: InlineKeyboard;
  },
): Promise<void> {
  const { overrideScreen, text, entities, parseMode, replyMarkup } = options;
  const media = resolveScreenMedia(overrideScreen, visual);
  await renderViewWithBanner(
    ctx,
    {
      rezeisAdminUrl: deps.urls.rezeisAdminUrl,
      rememberScreenBannerFileId: deps.rememberScreenBannerFileId,
      logger: deps.logger
        ? {
            warn: (obj, msg): void => {
              deps.logger?.warn(obj as Record<string, unknown>, msg);
            },
          }
        : undefined,
    },
    {
      text,
      entities,
      parseMode,
      replyMarkup,
      bannerRef: media?.ref ?? null,
      mediaKind: media?.kind,
      screenShortId: overrideScreen?.shortId,
      ownBannerUrl: screenMediaKind(overrideScreen) !== null ? overrideScreen?.mediaUrl : null,
    },
  );
}

/**
 * The global operator/welcome banner reference — ALWAYS the configured banner
 * (unlike `resolveScreenBannerRef`, this is NOT gated by `bannerApplyAll`,
 * because the welcome screen shows its banner unconditionally). Prefers the
 * cached Telegram `file_id` (instant) over the URL. `null` when none set.
 */
export function resolveWelcomeBannerRef(visual: BotVisualConfig): string | null {
  const fileId = (visual.bannerFileId ?? '').trim();
  if (fileId.length > 0) return fileId;
  const url = (visual.bannerUrl ?? '').trim();
  if (url.length > 0) return url;
  return null;
}

/**
 * Render a view (text + keyboard) while correctly transitioning the CURRENT
 * message's banner to the target one — the missing piece that let a sub-screen's
 * banner linger after navigating back:
 *
 *   • target has a banner → swap/send it (`renderScreenWithBanner`).
 *   • target has NO banner but the live message is a photo, video or GIF → it
 *     carries a stale banner from another screen; Telegram can't turn a media
 *     message into text via an edit (a caption edit would keep the old media),
 *     so delete + resend as text.
 *   • otherwise → plain in-place text/caption edit.
 *
 * Used by every screen transition (menu:main back-navigation, named
 * override screens via `renderScreenOrEdit`, and the dynamic `screen:*`
 * handler) so the message always shows the TARGET screen's banner — its
 * own photo / video / GIF, the global banner when "one banner for all
 * screens" is on, or none — never whichever screen the user came from.
 */
export async function renderViewWithBanner(
  ctx: Context,
  deps: ScreenBannerDeps,
  options: {
    readonly text: string;
    readonly entities?: readonly TgEntity[];
    readonly parseMode?: 'HTML';
    readonly replyMarkup?: InlineKeyboard;
    readonly bannerRef: string | null;
    /** How the banner is sent (`RenderScreenOptions.mediaKind`); photo when omitted. */
    readonly mediaKind?: ScreenMediaKind;
    /** Screen shortId — enables durable file_id stamping of its own banner. */
    readonly screenShortId?: string;
    /** The screen's OWN media mediaUrl (for durable file_id stamping). */
    readonly ownBannerUrl?: string | null;
    /**
     * Pre-resolved sendable source used when the target banner can't be
     * expressed as a `bannerRef` string — e.g. the welcome screen's BUNDLED
     * default banner (a local `assets/banners/...` file). Takes precedence
     * over `bannerRef` resolution.
     */
    readonly bannerSource?: BannerPhotoSource;
  },
): Promise<void> {
  if (options.bannerRef !== null || options.bannerSource !== undefined) {
    const handled = await renderScreenWithBanner(
      ctx,
      {
        text: options.text,
        entities: options.entities,
        parseMode: options.parseMode,
        replyMarkup: options.replyMarkup,
        bannerRef: options.bannerRef,
        mediaKind: options.mediaKind,
        screenShortId: options.screenShortId,
        ownBannerUrl: options.ownBannerUrl,
        bannerSource: options.bannerSource,
      },
      deps,
    );
    if (handled) return;
    // Banner failed to resolve — fall through to the text paths below.
  }

  if (liveMediaKind(ctx) !== null) {
    const chatId = ctx.chat?.id;
    if (chatId !== undefined) {
      await ctx.deleteMessage().catch(() => undefined);
      const html = options.parseMode === 'HTML';
      await ctx.api
        .sendMessage(chatId, options.text, {
          parse_mode: html ? 'HTML' : undefined,
          entities:
            !html && options.entities && options.entities.length > 0
              ? [...options.entities]
              : undefined,
          reply_markup: options.replyMarkup,
        })
        .catch(() =>
          // Stray markup / entity issue — never strand the user: resend the
          // text with no parse mode so a delivery still lands.
          ctx.api
            .sendMessage(chatId, options.text, { reply_markup: options.replyMarkup })
            .catch(() => undefined),
        );
      return;
    }
  }

  await editOrReply(ctx, {
    text: options.text,
    entities: options.entities,
    parseMode: options.parseMode,
    replyMarkup: options.replyMarkup,
  });
}
