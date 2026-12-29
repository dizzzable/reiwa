'use strict';
// Reiwa #28: use the real router, pages, CSS and declarative login/register extension.
// Only synthetic same-origin reads are served. No credentials or real registration.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const engines = require('playwright-core');
const { DEFAULT_PUBLIC_CONFIG } = require('../web/src/types/branding.ts');
const dist = path.resolve(process.env.QUALITY_DIST || path.join(__dirname, '../web/dist'));
const origin = 'http://127.0.0.1:4331';
const cases = [
  [1296, 'classic', 'left', 'medium', true],
  [1296, 'classic', 'left', 'medium', false],
  [1440, 'split', 'left', 'narrow', true],
  [1440, 'split', 'right', 'wide', true],
  [1024, 'split', 'right', 'medium', false],
  [390, 'split', 'right', 'wide', true],
  [320, 'classic', 'left', 'narrow', true],
  [768, 'split', 'left', 'medium', false],
];

async function check(browser, engine, [width, format, side, size, plugin]) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, locale: 'ru-RU', serviceWorkers: 'block' });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const config = structuredClone(DEFAULT_PUBLIC_CONFIG);
  config.platformBranding = { ...config.platformBranding, entry: {
    // A real override must win over the base width on both screens.
    format, side, width: plugin ? (size === 'wide' ? 'narrow' : 'wide') : size,
    visual: 'globe', showProviders: true, showCreateAccount: true,
  } };
  const entry = {
    title: { ru: 'Atlas', en: 'Atlas' },
    message: { ru: 'Вход', en: 'Welcome' },
    auth: { layout: 'providers-first', buttons: 'adaptive', order: ['GOOGLE'], accountButton: 'accent', collapse: true, width: size },
    skin: { font: 'system', radius: 22, easing: 'ease', duration: 220, accent: '#54ccba', gradient: '#834ee8' },
  };
  const beforeReply = [];
  let pluginReads = 0;
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin || route.request().method() !== 'GET') return route.abort();
    const k = url.pathname;
    if (k.startsWith('/api/')) {
      if (k.endsWith('/public-config')) return route.fulfill({ json: config });
      if (k.endsWith('/platform-policy')) return route.fulfill({ json: { accessMode: 'PUBLIC' } });
      if (k.endsWith('/auth/ext/providers')) return route.fulfill({ json: { providers: [{ provider: 'GOOGLE' }] } });
      if (k.includes('/extension-entry/cabinet.')) {
        const register = k.endsWith('.register');
        // Observe the newly mounted form before it knows its own plugin settings.
        if (plugin && pluginReads > 0) {
          const link = register ? '/sign-in' : '/register';
          const selector = 'a[href^="' + link + '"]';
          await page.locator(selector).first().waitFor({ state: 'attached' });
          beforeReply.push(await page.locator('[data-entry-card]').boundingBox());
        }
        pluginReads++;
        return route.fulfill({ json: plugin ? [entry] : [] });
      }
      if (k.endsWith('/session')) return route.fulfill({ status: 401, json: {} });
      return route.fulfill({ json: {} });
    }
    const file = path.resolve(dist, '.' + k);
    if (!file.startsWith(dist + path.sep)) return route.abort();
    return route.fulfill({ path: fs.existsSync(file) && fs.statSync(file).isFile() ? file : path.join(dist, 'index.html') });
  });
  const toggle = page.locator('[aria-controls="entry-credentials"]');
  async function measure() {
    const card = page.locator('[data-entry-card]');
    await card.waitFor();
    if (plugin) {
      await card.locator('h1', { hasText: 'Atlas' }).waitFor();
      await toggle.waitFor();
    }
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(300);
    const box = await card.boundingBox();
    assert(box && box.width > 0 && box.x >= 0 && box.x + box.width <= width + 1);
    return box;
  }
  try {
    await page.goto(origin + '/sign-in');
    const login = await measure();
    await page.locator('a[href^="/register"]:visible').first().click();
    await page.waitForURL(/\/register(?:\?|$)/);
    await page.locator('a[href^="/sign-in"]').first().waitFor();
    const positions = [login, await measure()];
    if (plugin) {
      await toggle.click();
      await page.locator('[aria-controls="entry-credentials"][aria-expanded="true"]').waitFor();
      positions.push(await measure());
    }
    await page.locator('a[href^="/sign-in"]:visible').first().click();
    await page.waitForURL(/\/sign-in(?:\?|$)/);
    await page.locator('a[href^="/register"]:visible').first().waitFor();
    positions.push(await measure());
    if (plugin) {
      assert.equal(beforeReply.length, 2);
      positions.push(...beforeReply);
    }
    const geometry = positions.map(p => [p.x, p.width]);
    for (const p of positions) {
      assert(Math.abs(p.x - login.x) < 1 && Math.abs(p.width - login.width) < 1, JSON.stringify(geometry));
    }
    if (width >= 1024) assert.equal(login.width, { narrow: 320, medium: 384, wide: 448 }[size]);
    const center = login.x + login.width / 2;
    if (format === 'classic' || width < 1024) assert(Math.abs(center - width / 2) < 1);
    else assert(Math.abs(center - (side === 'left' ? width / 4 + 8 : width * 3 / 4 - 8)) < 1);
    assert.deepEqual(errors, []);
    console.log('PASS', engine, width, format, side, size, plugin, JSON.stringify(geometry));
  } finally { await page.close(); }
}

(async () => {
  for (const engine of (process.env.QUALITY_BROWSERS || 'chromium').split(',')) {
    const browser = await engines[engine].launch({ headless: true, ...(engine === 'chromium' ? { channel: 'chrome' } : {}) });
    try { for (const scenario of cases) await check(browser, engine, scenario); }
    finally { await browser.close(); }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
