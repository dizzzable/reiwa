// No account, payment provider, server or tracking endpoint is contacted.
// Run against the actual distribution. Every request is intercepted below.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const engines = require('playwright-core');
const { DEFAULT_PUBLIC_CONFIG } = require('../web/src/types/branding.ts');
const { defaultStudio, defaultInterfaceMotion } = require('../src/application/ports/motion-studio.ts');
const {
  saveTrialSubscriptionProvisioningReceipt,
} = require('../web/src/lib/subscription-provisioning-receipt.ts');
const dist = path.resolve(process.env.QUALITY_DIST || path.join(__dirname, '../web/dist'));
const origin = 'http://127.0.0.1:4331';
const output = path.resolve(process.env.QUALITY_REPORT || path.join(__dirname, 'report'));
fs.mkdirSync(output, { recursive: true });
const metrics = [];
const subscription = {
  id: 'test-card',
  plan: { id: 'basic', name: 'Standard' },
  planName: 'Standard',
  profileName: 'Demo',
  status: 'ACTIVE',
  url: 'https://example.test/fixture',
  deviceLimit: 3,
  trafficLimit: 100,
  trafficUsed: 24,
  userRemnaId: 'demo',
  expiresAt: new Date(Date.now() + 864000000).toISOString(),
};
const modes = {
  dark: {
    width: 390,
    mode: 'dark',
    color: '#7941af',
    gradient: 'linear-gradient(90deg, #341554 0%, #593381 75%, #184484 100%)',
  },
  light: {
    width: 1280,
    mode: 'light',
    color: '#075342',
    gradient: 'linear-gradient(135deg,#aff9cc,#aff4ed)',
  },
  custom: {
    width: 360,
    mode: 'dark',
    color: '#ff9062',
    gradient: 'radial-gradient(circle at 30% 25%,#ed812c 0%,#a82b21 38%,#522552 90%)',
  },
};
async function run(browser, engine, name, operation = 'existing') {
  const { width, mode, color, gradient } = modes[name];
  const creating = operation !== 'existing';
  const reduced = operation === 'reduced';
  const ctx = await browser.newContext({
    locale: 'ru-RU',
    viewport: { width, height: 844 },
    serviceWorkers: 'block',
    reducedMotion: reduced ? 'reduce' : 'no-preference',
    colorScheme: mode,
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  const errors = [],
    js = new Set(),
    requests = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const session = {
    id: 'fixture',
    name: 'Demo',
    username: 'fixture',
    role: 'USER',
    telegramId: null,
    onboardingCompleted: true,
    rulesAccepted: true,
    language: 'ru',
    createdAt: '2026-10-19T13:00:00Z',
    themeMode: mode,
  };
  const config = structuredClone(DEFAULT_PUBLIC_CONFIG);
  const studio = defaultStudio();
  Object.assign(studio.create, { effects: ['particles'], durationMs: 2600 });
  const ui = defaultInterfaceMotion();
  if (name === 'custom')
    Object.assign(ui, { routes: 'soft', navigation: 'expressive', buttons: 'soft', numbers: 'soft' });
  Object.assign(config.branding, {
    primary: color,
    themeDefaultMode: mode,
    cardGradient: gradient,
    cardPattern: null,
    cardEffect: 'NONE',
    motionStudio: studio,
    interfaceMotion: ui,
  });
  if (mode === 'light')
    Object.assign(config.branding, { bgPrimary: '#f6f7fa', bgSecondary: '#efeff7', textPrimary: '#123123' });
  const data = {
    '/session': session,
    '/subscriptions/all': { subscriptions: [{ ...subscription, isTrial: creating }] },
    '/public-config': config,
    '/devices': { devices: [] },
    '/devices/subscription/test-card': { devices: [] },
    '/add-ons/subscriptions/test-card': { addOns: [] },
    '/activity/add-on-entitlements': { entitlements: [] },
    '/subscription/action-policy': { canBuy: true, canRenew: true },
    '/plans': [],
    '/quests': { quests: [], pointsBalance: 0 },
    '/wheel': { enabled: false },
    '/contests': [],
    '/activity/notifications': { notifications: [], total: 0 },
  };
  const storage = {};
  if (creating)
    saveTrialSubscriptionProvisioningReceipt(
      { slotIndex: 0, subscriptionId: subscription.id },
      {
        storage: {
          getItem: (key) => storage[key] ?? null,
          setItem: (key, v) => {
            storage[key] = v;
          },
          removeItem: (key) => {
            delete storage[key];
          },
        },
      },
    );
  await page.addInitScript((values) => {
    for (const [k, v] of Object.entries(values)) sessionStorage.setItem(k, v);
    const counts = (window.quality = { frames: [], effects: [], actions: 0, extra: 0 });
    const clear = CanvasRenderingContext2D.prototype.clearRect;
    CanvasRenderingContext2D.prototype.clearRect = function (...args) {
      if (this.canvas.dataset.motionEffect) counts.frames.push(performance.now());
      return clear.apply(this, args);
    };
    new MutationObserver(() => {
      const effect = document.querySelector('[data-motion-effect]')?.dataset.motionEffect;
      if (effect && counts.effects.at(-1) !== effect) counts.effects.push(effect);
      if (!counts.actions && document.querySelector('[data-tour="subscription-actions"]'))
        counts.actions = performance.now();
    }).observe(document, { subtree: true, childList: true });
    const open = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, url, ...rest) {
      if (!counts.extra && /\/(quests|wheel|contests)(\?|$)/.test(String(url)))
        counts.extra = performance.now();
      return open.call(this, method, url, ...rest);
    };
  }, storage);
  await page.route('**/*', async (r) => {
    const url = new URL(r.request().url());
    if (url.origin !== origin) return r.abort();
    const k = url.pathname;
    if (k.startsWith('/api/')) {
      const key = k.replace(/^\/api\/v1/, '');
      requests.push(key);
      if (key.endsWith('/stream')) return r.fulfill({ status: 204 });
      return r.fulfill({ json: data[key] ?? {} });
    }
    const file = path.resolve(dist, '.' + k);
    if (!file.startsWith(dist + path.sep)) return r.abort();
    if (k.endsWith('.js')) js.add(file);
    return r.fulfill({
      path: fs.existsSync(file) && fs.statSync(file).isFile() ? file : path.join(dist, 'index.html'),
    });
  });
  try {
    await page.goto(origin + '/dashboard', { waitUntil: 'domcontentloaded' });
    const card = page
      .locator('[data-carousel-item-key="subscription:test-card"] [data-subscription-card-artwork]')
      .first();
    await card.waitFor();
    await page.locator('[data-tour="subscription-actions"]').waitFor();
    const bytes = [...js].reduce((n, k) => n + fs.statSync(k).size, 0);
    const coldRequests = requests.length;
    await page.waitForFunction(() => window.quality.extra > 0);
    await page.waitForFunction(() => document.readyState === 'complete');
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    await page.evaluate(() => document.fonts.ready);
    const state = await page.evaluate(() => window.quality);
    const gaps = state.frames
      .slice(1)
      .map((t, i) => t - state.frames[i])
      .sort((a, b) => a - b);
    const p95 = gaps[Math.floor(0.95 * gaps.length)] ?? 0;
    const facts = {
      engine,
      name,
      operation,
      bytes,
      coldRequests,
      requests: requests.length,
      frames: state.frames.length,
      p95,
    };
    console.log(JSON.stringify(facts));
    metrics.push(facts);
    assert.deepEqual(errors, []);
    const reads = requests.filter((k) => k === '/subscriptions/all').length;
    // Provisioning additionally reconciles the receipt with the persisted list.
    assert(creating ? reads >= 1 && reads <= 2 : reads === 1, 'unexpected subscription reads: ' + reads);
    if (!creating) {
      assert(state.extra >= state.actions, 'optional activities raced primary controls');
      assert(
        requests.filter((key) => !['/wheel', '/contests', '/quests'].includes(key)).length <= 20 &&
          requests.length <= 24,
        'dashboard request budget exceeded',
      );
      assert(bytes <= 1550000, 'initial uncompressed JS budget exceeded');
      assert(
        ![...js].some((k) =>
          /^(extension-schema|globe-geo|qrcode-vendor|engine-|texture-)/.test(path.basename(k)),
        ),
      );
      assert.equal(await page.evaluate(() => document.body.scrollWidth > innerWidth), false);
      const shot = async (label) => {
        await card.waitFor({ state: 'visible' });
        await page.evaluate(
          () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
        );
        // Only compare resting states. The route opacity can still be animated
        // when a cached card becomes visible during a warm navigation.
        await card.evaluate(async (el) => {
          const active = document
            .getAnimations()
            .filter(
              (a) => a.effect?.target?.contains(el) && Number.isFinite(a.effect?.getTiming().iterations),
            );
          await Promise.race([
            Promise.allSettled(active.map((a) => a.finished)),
            new Promise((resolve) => setTimeout(resolve, 800)),
          ]);
        });
        const clip = await card.boundingBox();
        assert(clip && clip.width > 140 && clip.height > 130, 'card bounds');
        return page.screenshot({ path: path.join(output, [engine, name, label].join('-') + '.png'), clip });
      };
      const first = await shot('first');
      const feed = page.getByTestId(width > 800 ? 'side-tab-settings' : 'tab-settings');
      assert(await feed.count(), 'settings shortcut');
      await feed.first().click();
      await page.waitForURL(/settings/);
      await card.waitFor({ state: 'detached' });
      await page
        .getByTestId(width > 800 ? 'side-tab-subscriptions' : 'tab-subscriptions')
        .first()
        .click();
      await page.waitForURL(/dashboard/);
      await card.waitFor();
      await page.evaluate(() => document.fonts.ready);
      const repeat = await shot('return');
      const result = await page.evaluate(
        async (images) => {
          const arrays = await Promise.all(
            images.map(async (source) => {
              const img = new Image();
              img.src = 'data:image/png;base64,' + source;
              await img.decode();
              const c = document.createElement('canvas');
              c.width = img.width;
              c.height = img.height;
              const x = c.getContext('2d');
              x.drawImage(img, 0, 0);
              return x.getImageData(0, 0, c.width, c.height).data;
            }),
          );
          const [a, b] = arrays;
          let diff = 0;
          for (let i = 0; i < a.length; i += 4)
            if (Math.max(...[0, 1, 2].map((n) => Math.abs(a[i + n] - b[i + n]))) > 16) diff++;
          const rgb = [0, 1, 2].map((channel) => {
            let sum = 0;
            for (let i = channel; i < a.length; i += 4) sum += a[i];
            return Math.round((sum * 4) / a.length);
          });
          return { equalSize: a.length === b.length, changed: (diff * 4) / a.length, rgb };
        },
        [first.toString('base64'), repeat.toString('base64')],
      );
      Object.assign(facts, result);
      const expected = { dark: [74, 52, 117], light: [170, 240, 214], custom: [159, 64, 55] }[name];
      assert(
        result.rgb.every((channel, i) => Math.abs(channel - expected[i]) <= 10),
        'theme drift: ' + JSON.stringify(result),
      );
      assert(result.equalSize && result.changed < 0.03, JSON.stringify(result));
      assert.deepEqual(await page.evaluate(() => window.quality.effects), []);
      return first;
    }
    if (reduced) {
      assert.equal(state.frames.length, 0);
      assert.deepEqual(state.effects, []);
    } else {
      assert.deepEqual(state.effects, ['particles']);
      assert(state.frames.length >= 10 && p95 < 180, 'severe stalls during creation');
    }
  } catch (error) {
    console.error(error);
    throw error;
  } finally {
    await ctx.close();
  }
}
(async () => {
  for (const name of (process.env.QUALITY_BROWSERS || 'chromium').split(',')) {
    const browser = await engines[name].launch({
      headless: true,
      ...(name === 'chromium' ? { channel: 'chrome' } : {}),
    });
    try {
      const pictures = [];
      for (const mode of Object.keys(modes)) pictures.push(await run(browser, name, mode));
      assert(!pictures[0].equals(pictures[2]), 'custom theme rendered the default card');
      for (const action of ['creation', 'reduced']) await run(browser, name, 'custom', action);
    } finally {
      await browser.close();
    }
  }
})()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => fs.writeFileSync(path.join(output, 'metrics.json'), JSON.stringify(metrics, null, 2)));
