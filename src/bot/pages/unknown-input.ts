/**
 * Anything the customer types that no command claims — «Не понял. Вот меню».
 *
 * `/start`, `/help`, `/lang`, `/rules`, `/paysupport` and `/support` each have a
 * handler above this page. Everything else typed into the chat — a question, a
 * forwarded message, `/menu` — reached nothing: the bot was silent, which reads
 * as a broken bot (completeness `cabinet-bot` D1). This page answers it once,
 * with the operator's text (`menu.unknown_action`, editable in «Тексты») and one
 * button back to the main menu.
 *
 * The answer carries the operator's emoji tokens as message entities, like every
 * other message the bot sends (`messageCopy`), and the back button's label is
 * drawn through `renderSystemButton` like every other system button.
 *
 * It is registered LAST: a command handler that matched does not call `next`, so
 * this page never sees a message the bot really understands. It answers only in
 * the customer's own chat — a group's chatter is not the bot's to answer.
 */
import { InlineKeyboard } from 'grammy';

import { renderSystemButton } from '../../infrastructure/bot-config/emoji-utils.js';
import { isOwnPrivateChat } from '../lib/bot-channel-gate.js';
import { messageCopy } from '../widgets/operator-copy.js';
import { coerceLocale } from './coerce-locale.js';
import type { PageRegistrar } from './types.js';

/** The operator-editable text of the answer («Тексты бота»). */
export const UNKNOWN_INPUT_KEY = 'menu.unknown_action';

export const registerUnknownInputPage: PageRegistrar = (bot, deps) => {
  bot.on('message:text', async (ctx) => {
    if (!isOwnPrivateChat(ctx)) return;
    const lang = coerceLocale(deps.userLocale.getSync(ctx.from?.id ?? 0));
    // One config read for the words and the button alike.
    const config = await deps.getConfig();
    const copy = messageCopy(deps.translator.t(UNKNOWN_INPUT_KEY, lang), config);
    const back = renderSystemButton(deps.translator.t('back_to_menu', lang), 'back', config);
    const keyboard = new InlineKeyboard();
    if (back.iconCustomEmojiId !== undefined) {
      keyboard.text({ text: back.text, icon_custom_emoji_id: back.iconCustomEmojiId }, 'menu:main');
    } else {
      keyboard.text(back.text, 'menu:main');
    }
    try {
      await ctx.reply(copy.text, {
        entities: copy.entities.length > 0 ? copy.entities : undefined,
        reply_markup: keyboard,
        link_preview_options: { is_disabled: true },
      });
    } catch (err: unknown) {
      deps.logger?.warn({ err, telegramId: ctx.from?.id }, 'unknown-input: answer failed');
    }
  });
};
