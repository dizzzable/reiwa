/**
 * Bot pages barrel.
 *
 * Wave A (v0.5.0) pruned the bot down to its essential role: an entry
 * point into the web cabinet plus a delivery channel for admin-side
 * notifications. The bot does NOT replicate cabinet UX — no sub /
 * plan / promo / activity / referral-stats screens. Those all live in
 * the SPA / Mini App.
 *
 * What stays:
 *  - `start`     — `/start` welcome + main keyboard (cabinet entry).
 *  - `menu`      — `back_to_menu` + `check_channel` callbacks.
 *  - `help-callback` — fallback help screen when support_url is
 *                       unconfigured (the keyboard's Помощь button is
 *                       a `support_url` direct deep-link by default).
 *  - `help`      — `/help` slash-command surfacing the same fallback.
 *  - `invite`    — `invite` callback emitting the share link;
 *                   stats card lives in the cabinet.
 *  - `inline-share` — inline mode: `@bot …` in any chat offers the
 *                   sender’s referral link. Enabled in @BotFather.
 *  - `rules`     — `rules` callback AND the `/rules` command, both
 *                   rendering the same admin-managed rules screen.
 *  - `paysupport`— `/paysupport`, which Telegram expects from a bot that
 *                   takes payments; points at support.
 *  - `payments`  — Telegram Stars: the pre-checkout answer and the
 *                   successful-payment hand-off to rezeis. Only this
 *                   process receives those updates.
 *  - `lang`      — `/lang` callback picker for the user's locale
 *                   (admin-managed translations follow the choice).
 *  - `dynamic-screen` — universal `screen:<shortId>` callback that
 *                   resolves an admin-defined BotFlow screen.
 *  - `stale-button` — the last handler: a button nothing above knows gets
 *                   «Меню обновилось» and the current main menu.
 *  - `unknown-input` — the last handler for TEXT: anything typed into the chat
 *                   that no command claimed gets «Не понял. Вот меню» and a
 *                   button back to it (completeness `cabinet-bot` D1).
 */
export { registerDynamicScreenPage } from './dynamic-screen.js';
export { registerSupportCommandPage } from './support-command.js';
export { registerClosePage } from './close.js';
export { registerHelpCallbackPage } from './help-callback.js';
export { registerHelpCommandPage } from './help.js';
export { registerInlineSharePage } from './inline-share.js';
export { registerInvitePage } from './invite.js';
export { registerLangPage } from './lang.js';
export { registerPaymentsPage } from './payments.js';
export { registerPaySupportPage } from './paysupport.js';
export { registerMenuPage } from './menu.js';
export { registerQuestChannelPage } from './quest-channel.js';
export { registerRulesPage } from './rules.js';
export { registerStaleButtonPage } from './stale-button.js';
export { registerStartPage } from './start.js';
export { registerUnknownInputPage } from './unknown-input.js';
export { replyWithEntities } from './reply.js';
export type {
  BotContext,
  BotSession,
  BotUrls,
  PageDeps,
  PageRegistrar,
  UserLocaleSyncCache,
} from './types.js';
