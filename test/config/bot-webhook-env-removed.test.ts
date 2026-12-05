/**
 * The schema promised a webhook mode this bot does not have.
 *
 * `BOT_SECRET_TOKEN` was declared with a comment about `BOT_SETUP_WEBHOOK` —
 * a variable that was never in the schema — and the bot only ever runs on
 * long polling (`bot.start()`), never `setWebhook`. The docs and `.env.example`
 * already said the variable did not exist; the schema was the last place that
 * said it did. An operator who found it there set a secret nothing read.
 */
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { loadConfig } from '../../src/core/config/app.config.js';

const SCHEMA = new URL('../../src/core/config/app.config.ts', import.meta.url);

describe('bot webhook configuration', () => {
  it('is not declared in the config schema, comment included', () => {
    const source = readFileSync(SCHEMA, 'utf8');
    expect(source).not.toMatch(/BOT_SECRET_TOKEN/);
    // The comment named it without declaring it; the bot never called setWebhook.
    expect(source).not.toMatch(/BOT_SETUP_WEBHOOK/);
  });

  it('does not reach the loaded configuration', () => {
    const config = loadConfig({
      BOT_SECRET_TOKEN: 'telegram-set-me',
      BOT_SETUP_WEBHOOK: 'true',
    } as NodeJS.ProcessEnv);
    expect(Object.keys(config)).not.toContain('BOT_SECRET_TOKEN');
    expect(Object.keys(config)).not.toContain('BOT_SETUP_WEBHOOK');
  });
});
