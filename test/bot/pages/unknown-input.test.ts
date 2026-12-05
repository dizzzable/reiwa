/**
 * Anything the customer types that no command claims used to get silence — no
 * `<message>` handler existed at all (completeness `cabinet-bot` D1). The page
 * answers once with the operator's text and one button back to the main menu.
 *
 * Pinned here:
 *   • the answer uses `menu.unknown_action`, drawn like every other operator
 *     text — `:slug:` pack emoji as glyphs and a `custom_emoji` entity;
 *   • the button is «◀️ В меню» (`back_to_menu`) with callback `menu:main`, the
 *     handler that redraws the menu in place;
 *   • nothing is answered outside the customer's own private chat.
 */
import { describe, expect, it } from 'vitest';

import { UNKNOWN_INPUT_KEY, registerUnknownInputPage } from '../../../src/bot/pages/unknown-input.js';
import type { BotContext } from '../../../src/bot/pages/types.js';
import {
  FIRE_ENTITY,
  OPERATOR_TEXT_GLYPHS,
  buildDeps,
  buildFakeBot,
  buildFakeCtx,
  operatorEmojiConfig,
  withOperatorText,
} from './helpers.js';

interface ReplyOptions {
  entities?: unknown;
  reply_markup: { inline_keyboard: Array<Array<{ text: string; callback_data?: string }>> };
}

function ownChat(fromId = 7): Record<string, unknown> {
  return { id: fromId, type: 'private' };
}

function register() {
  const bot = buildFakeBot();
  const { deps } = buildDeps({ config: operatorEmojiConfig() });
  registerUnknownInputPage(
    bot as unknown as Parameters<typeof registerUnknownInputPage>[0],
    { ...deps, translator: withOperatorText(deps.translator, [UNKNOWN_INPUT_KEY]) },
  );
  return { bot, handler: bot.updateHandlers.get('message:text') };
}

function ctxFor(chat: Record<string, unknown>, fromId = 7) {
  const ctx = buildFakeCtx({ from: { id: fromId } });
  return {
    ...ctx,
    chat,
    update: { update_id: 1, message: { message_id: 3, date: 0, chat, text: 'помогите' } },
  };
}

describe('registerUnknownInputPage', () => {
  it('registers a handler for typed text', () => {
    const { handler } = register();
    expect(handler).toBeDefined();
  });

  it('answers with the operator’s text, emoji tokens as glyphs and entities', async () => {
    const { handler } = register();
    const ctx = ctxFor(ownChat());
    await handler!(ctx as unknown as BotContext);

    expect(ctx.reply).toHaveBeenCalledTimes(1);
    const [text, options] = ctx.reply.mock.calls[0] as [string, ReplyOptions];
    expect(text).toBe(OPERATOR_TEXT_GLYPHS);
    expect(options.entities).toEqual([FIRE_ENTITY]);
    expect(options.reply_markup.inline_keyboard[0][0]).toMatchObject({
      callback_data: 'menu:main',
    });
  });

  it('draws the back button from `back_to_menu` and routes it to the menu', async () => {
    const { handler } = register();
    const ctx = ctxFor(ownChat());
    await handler!(ctx as unknown as BotContext);
    const [, options] = ctx.reply.mock.calls[0] as [string, ReplyOptions];
    // The injectable translator passes keys through; the pack's own words are
    // pinned by the i18n parity specs. What matters here is WHICH key is read.
    expect(options.reply_markup.inline_keyboard[0][0].text).toBe('ru:back_to_menu');
    expect(options.reply_markup.inline_keyboard[0][0].callback_data).toBe('menu:main');
  });

  it('says nothing outside the customer’s own private chat', async () => {
    const { handler } = register();
    const group = ctxFor({ id: -1001, type: 'supergroup' });
    await handler!(group as unknown as BotContext);
    expect(group.reply).not.toHaveBeenCalled();

    // A private chat that is not the user's own is not this chat either.
    const other = ctxFor(ownChat(99), 7);
    await handler!(other as unknown as BotContext);
    expect(other.reply).not.toHaveBeenCalled();
  });

  it('renders in the customer’s persisted locale', async () => {
    const bot = buildFakeBot();
    const { deps } = buildDeps({ initialUserId: 7, initialLocale: 'en' });
    registerUnknownInputPage(bot as unknown as Parameters<typeof registerUnknownInputPage>[0], deps);
    const ctx = ctxFor(ownChat());
    await bot.updateHandlers.get('message:text')!(ctx as unknown as BotContext);
    expect(ctx.reply.mock.calls[0][0]).toBe('en:menu.unknown_action');
  });
});
