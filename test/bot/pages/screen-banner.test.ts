/**
 * A screen's own media in the bot: photo, video and GIF.
 *
 * The panel lets the operator attach a picture, a GIF or a video to a screen
 * (its upload saves png / jpeg / webp as PHOTO, GIF as ANIMATION, mp4 / webm /
 * avi as VIDEO). The bot used to render only the photo and showed every other
 * screen as bare text. Pinned here, for each kind, every transition the photo
 * already had: first send from a text message, swap in place from a media
 * message (across kinds too), back to text without the old media lingering,
 * the 1024-character caption, HTML captions and premium emoji, the fallbacks,
 * and the file_id cache.
 */
import { InputFile } from 'grammy';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  renderScreenOrEdit,
  resolveScreenMedia,
  screenMediaKind,
} from '../../../src/bot/pages/screen-banner.js';
import { DEFAULT_BOT_CONFIG } from '../../../src/infrastructure/bot-config/cache.js';
import type { BotScreen, BotVisualConfig, TgEntity } from '../../../src/infrastructure/bot-config/types.js';

type Kind = 'photo' | 'video' | 'animation';
type LiveMessage = 'text' | Kind;

const VISUAL: BotVisualConfig = { ...DEFAULT_BOT_CONFIG.visual, bannerApplyAll: false };

function screen(over: Partial<BotScreen> = {}): BotScreen {
  return {
    id: 's-1',
    shortId: 'sh1',
    name: 'promo',
    textRu: 'Акция',
    textEn: '',
    parseMode: 'plain',
    mediaType: null,
    mediaFileId: null,
    mediaUrl: null,
    isRoot: false,
    buttons: [],
    ...over,
  };
}

/** The message the pressed button sits under, as Telegram sends it. */
function liveMessage(kind: LiveMessage): Record<string, unknown> {
  const base = { message_id: 10, date: 1, chat: { id: 7, type: 'private' } };
  switch (kind) {
    case 'photo':
      return { ...base, photo: [{ file_id: 'old-photo' }], caption: 'было' };
    case 'video':
      return { ...base, video: { file_id: 'old-video' }, caption: 'было' };
    case 'animation':
      // A GIF message carries both `animation` and `document`.
      return { ...base, animation: { file_id: 'old-gif' }, document: { file_id: 'old-gif' }, caption: 'было' };
    case 'text':
    default:
      return { ...base, text: 'было' };
  }
}

function fakeCtx(live: LiveMessage) {
  return {
    chat: { id: 7 },
    callbackQuery: { data: 'screen:sh1', message: liveMessage(live) },
    deleteMessage: vi.fn().mockResolvedValue(true),
    editMessageMedia: vi.fn().mockResolvedValue(true),
    editMessageText: vi.fn().mockResolvedValue(true),
    editMessageCaption: vi.fn().mockResolvedValue(true),
    api: {
      sendPhoto: vi.fn().mockResolvedValue({ photo: [{ file_id: 'small' }, { file_id: 'tg-photo' }] }),
      sendVideo: vi.fn().mockResolvedValue({ video: { file_id: 'tg-video' } }),
      sendAnimation: vi.fn().mockResolvedValue({ animation: { file_id: 'tg-gif' }, document: { file_id: 'tg-doc' } }),
      sendMessage: vi.fn().mockResolvedValue({ message_id: 11 }),
    },
  };
}
type FakeCtx = ReturnType<typeof fakeCtx>;

function deps(remember: (shortId: string, mediaUrl: string, fileId: string) => void = vi.fn()) {
  return {
    urls: { publicWebUrl: null, miniAppUrl: null, rezeisAdminUrl: 'http://rezeis:8000' },
    logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() },
    rememberScreenBannerFileId: remember,
  };
}

async function render(
  ctx: FakeCtx,
  target: BotScreen | null,
  over: { text?: string; entities?: TgEntity[]; parseMode?: 'HTML'; visual?: BotVisualConfig; remember?: (shortId: string, mediaUrl: string, fileId: string) => void } = {},
): Promise<ReturnType<typeof deps>> {
  const d = deps(over.remember);
  await renderScreenOrEdit(
    ctx as unknown as Parameters<typeof renderScreenOrEdit>[0],
    d as unknown as Parameters<typeof renderScreenOrEdit>[1],
    over.visual ?? VISUAL,
    {
      overrideScreen: target,
      text: over.text ?? 'Акция',
      entities: over.entities,
      parseMode: over.parseMode,
    },
  );
  return d;
}

const SEND: Record<Kind, 'sendPhoto' | 'sendVideo' | 'sendAnimation'> = {
  photo: 'sendPhoto',
  video: 'sendVideo',
  animation: 'sendAnimation',
};

/** A screen of each kind, by a Telegram file_id (no fetch, no cache). */
function mediaScreen(kind: Kind, ref = `file-${kind}`): BotScreen {
  return screen({ mediaType: kind, mediaFileId: ref, mediaUrl: null });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('screenMediaKind / resolveScreenMedia — what the panel stores', () => {
  it('PHOTO, VIDEO and ANIMATION render as their kind; DOCUMENT and none keep the text render', () => {
    expect(screenMediaKind(screen({ mediaType: 'photo', mediaUrl: '/uploads/bot-flow/a.jpg' }))).toBe('photo');
    expect(screenMediaKind(screen({ mediaType: 'video', mediaUrl: '/uploads/bot-flow/a.mp4' }))).toBe('video');
    expect(screenMediaKind(screen({ mediaType: 'animation', mediaUrl: '/uploads/bot-flow/a.gif' }))).toBe('animation');
    expect(screenMediaKind(screen({ mediaType: 'document', mediaUrl: '/uploads/bot-flow/a.pdf' }))).toBeNull();
    expect(screenMediaKind(screen())).toBeNull();
    expect(screenMediaKind(null)).toBeNull();
  });

  it('a library GIF saved as PHOTO by «Карта бота» is an animation, not a still frame', () => {
    expect(screenMediaKind(screen({ mediaType: 'photo', mediaUrl: '/uploads/bot-banners/b1.GIF' }))).toBe('animation');
    expect(screenMediaKind(screen({ mediaType: 'photo', mediaUrl: 'https://cdn.example/x.gif?v=2' }))).toBe('animation');
    expect(screenMediaKind(screen({ mediaType: 'photo', mediaUrl: '/uploads/bot-banners/gif.png' }))).toBe('photo');
  });

  it('the screen’s own clip wins over the global banner; the global banner is always a photo', () => {
    const visual = { ...VISUAL, bannerApplyAll: true, bannerUrl: 'https://cdn.example/global.gif' };
    expect(resolveScreenMedia(mediaScreen('video'), visual)).toEqual({ ref: 'file-video', kind: 'video' });
    expect(resolveScreenMedia(screen({ mediaType: 'document', mediaUrl: '/x.pdf' }), visual)).toEqual({
      ref: 'https://cdn.example/global.gif',
      kind: 'photo',
    });
  });
});

describe.each<Kind>(['photo', 'video', 'animation'])('a %s screen', (kind) => {
  it('from a text message: deletes it and sends the media with caption and keyboard', async () => {
    const ctx = fakeCtx('text');
    await render(ctx, mediaScreen(kind));
    expect(ctx.deleteMessage).toHaveBeenCalledTimes(1);
    expect(ctx.api[SEND[kind]]).toHaveBeenCalledTimes(1);
    const [chatId, source, opts] = ctx.api[SEND[kind]].mock.calls[0] as [number, string, Record<string, unknown>];
    expect(chatId).toBe(7);
    expect(source).toBe(`file-${kind}`);
    expect(opts.caption).toBe('Акция');
    if (kind === 'video') expect(opts.supports_streaming).toBe(true);
    for (const other of (['photo', 'video', 'animation'] as const).filter((k) => k !== kind)) {
      expect(ctx.api[SEND[other]]).not.toHaveBeenCalled();
    }
    expect(ctx.api.sendMessage).not.toHaveBeenCalled();
    expect(ctx.editMessageText).not.toHaveBeenCalled();
  });

  it.each<LiveMessage>(['photo', 'video', 'animation'])('from a %s message: swaps the media in place', async (live) => {
    const ctx = fakeCtx(live);
    await render(ctx, mediaScreen(kind));
    expect(ctx.deleteMessage).not.toHaveBeenCalled();
    expect(ctx.editMessageMedia).toHaveBeenCalledTimes(1);
    const [media] = ctx.editMessageMedia.mock.calls[0] as [Record<string, unknown>];
    expect(media.type).toBe(kind);
    expect(media.media).toBe(`file-${kind}`);
    expect(media.caption).toBe('Акция');
  });

  it('a caption over 1024 characters is clipped, and premium emoji past the cut dropped', async () => {
    const ctx = fakeCtx('text');
    const text = '🔥' + 'а'.repeat(1500);
    const kept: TgEntity = { type: 'custom_emoji', offset: 0, length: 2, custom_emoji_id: '5368324170671202286' };
    const cut: TgEntity = { type: 'custom_emoji', offset: 1200, length: 2, custom_emoji_id: '5368324170671202287' };
    await render(ctx, mediaScreen(kind), { text, entities: [kept, cut] });
    const opts = ctx.api[SEND[kind]].mock.calls[0]?.[2] as { caption: string; caption_entities: TgEntity[] };
    expect(opts.caption).toHaveLength(1024);
    expect(opts.caption.endsWith('...')).toBe(true);
    expect(opts.caption_entities).toEqual([kept]);
  });

  it('an HTML screen is sent with parse_mode and no entities; broken markup is resent plain', async () => {
    const ctx = fakeCtx('text');
    ctx.api[SEND[kind]]
      .mockRejectedValueOnce(new Error("Bad Request: can't parse entities: unclosed tag"))
      .mockResolvedValueOnce({});
    await render(ctx, mediaScreen(kind), { text: '<b>Акция', parseMode: 'HTML' });
    const first = ctx.api[SEND[kind]].mock.calls[0]?.[2] as Record<string, unknown>;
    expect(first.parse_mode).toBe('HTML');
    expect(first.caption_entities).toBeUndefined();
    const retry = ctx.api[SEND[kind]].mock.calls[1]?.[2] as Record<string, unknown>;
    expect(retry.parse_mode).toBeUndefined();
    expect(retry.caption).toBe('<b>Акция');
    expect(ctx.api.sendMessage).not.toHaveBeenCalled();
  });

  it('Telegram refusing the media still leaves the user the screen as text', async () => {
    const ctx = fakeCtx('text');
    ctx.api[SEND[kind]].mockRejectedValueOnce(new Error('Bad Request: wrong file identifier'));
    const d = await render(ctx, mediaScreen(kind));
    expect(ctx.api.sendMessage).toHaveBeenCalledWith(7, 'Акция', expect.any(Object));
    expect(d.logger.warn).toHaveBeenCalledWith(expect.anything(), `screen-banner: ${SEND[kind]} failed`);
  });

  it('back to a screen without media: the old media is deleted, not left under new text', async () => {
    const ctx = fakeCtx(kind);
    await render(ctx, screen());
    expect(ctx.deleteMessage).toHaveBeenCalledTimes(1);
    expect(ctx.api.sendMessage).toHaveBeenCalledWith(7, 'Акция', expect.any(Object));
    expect(ctx.editMessageCaption).not.toHaveBeenCalled();
  });
});

describe('a screen with media, and the uploads the panel serves', () => {
  function stubFetch(bytes: number) {
    const fetchMock = vi.fn().mockImplementation(async () =>
      new Response(new Uint8Array(bytes), { status: 200, headers: { 'content-length': String(bytes) } }),
    );
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it('a 15 MB video upload is fetched and sent (the photo cap of 9 MB is for photos)', async () => {
    const fetchMock = stubFetch(15 * 1024 * 1024);
    const ctx = fakeCtx('text');
    await render(ctx, screen({ mediaType: 'video', mediaUrl: '/uploads/bot-flow/s-1-big.mp4' }));
    expect(fetchMock).toHaveBeenCalledWith('http://rezeis:8000/uploads/bot-flow/s-1-big.mp4');
    expect(ctx.api.sendVideo.mock.calls[0]?.[1]).toBeInstanceOf(InputFile);
  });

  it('a photo over 9 MB still falls back to text, as before', async () => {
    stubFetch(15 * 1024 * 1024);
    const ctx = fakeCtx('text');
    await render(ctx, screen({ mediaType: 'photo', mediaUrl: '/uploads/bot-flow/s-1-big.jpg' }));
    expect(ctx.api.sendPhoto).not.toHaveBeenCalled();
    expect(ctx.editMessageText).toHaveBeenCalledWith('Акция', expect.any(Object));
  });

  it.each<[Kind, string, string]>([
    ['video', '/uploads/bot-flow/s-1-cache.mp4', 'tg-video'],
    ['animation', '/uploads/bot-flow/s-1-cache.gif', 'tg-gif'],
    ['photo', '/uploads/bot-flow/s-1-cache.jpg', 'tg-photo'],
  ])('%s: the file_id Telegram returns is cached and stamped; the next render does not re-download', async (kind, url, fileId) => {
    const fetchMock = stubFetch(1024);
    const remember = vi.fn();
    const first = fakeCtx('text');
    await render(first, screen({ mediaType: kind, mediaUrl: url }), { remember });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(remember).toHaveBeenCalledWith('sh1', url, fileId);

    const second = fakeCtx(kind);
    await render(second, screen({ mediaType: kind, mediaUrl: url }), { remember });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [media] = second.editMessageMedia.mock.calls[0] as [Record<string, unknown>];
    expect(media).toMatchObject({ type: kind, media: fileId });
  });

  it('a library GIF stored as PHOTO goes out with sendAnimation', async () => {
    const ctx = fakeCtx('text');
    await render(ctx, screen({ mediaType: 'photo', mediaFileId: 'lib-gif', mediaUrl: '/uploads/bot-banners/lib.gif' }));
    expect(ctx.api.sendAnimation).toHaveBeenCalledWith(7, 'lib-gif', expect.any(Object));
    expect(ctx.api.sendPhoto).not.toHaveBeenCalled();
  });

  it('a DOCUMENT screen keeps the text render', async () => {
    const ctx = fakeCtx('text');
    await render(ctx, screen({ mediaType: 'document', mediaFileId: 'doc-1' }));
    expect(ctx.editMessageText).toHaveBeenCalledWith('Акция', expect.any(Object));
    expect(ctx.deleteMessage).not.toHaveBeenCalled();
  });

  it('a swap Telegram finds unchanged is not logged as a failure', async () => {
    const ctx = fakeCtx('video');
    ctx.editMessageMedia.mockRejectedValueOnce(new Error('Bad Request: message is not modified'));
    const d = await render(ctx, mediaScreen('video'));
    expect(d.logger.warn).not.toHaveBeenCalled();
  });
});
