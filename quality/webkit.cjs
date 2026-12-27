// Exercise a local build in Playwright WebKit. Device profiles emulate layout,
// DPR, UA and touch. They do not substitute for testing Safari on Apple hardware.
const { webkit, devices } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DEFAULT_PUBLIC_CONFIG } = require('../web/src/types/branding.ts');
const {
  saveSubscriptionProvisioningReceipt,
} = require('../web/src/lib/subscription-provisioning-receipt.ts');
const {
  creationEffects,
  removalEffects,
  defaultStudio,
} = require('../src/application/ports/motion-studio.ts');
const dist = path.resolve(process.env.QUALITY_DIST || path.join(__dirname, '../web/dist'));
const out = path.resolve(process.env.QUALITY_REPORT || path.join(__dirname, 'report/webkit'));
fs.mkdirSync(out, { recursive: true });
const origin = 'http://127.0.0.1:4331';
const sub = {
  id: 'fixture',
  plan: { id: 'vip', name: 'Reiwa Plus' },
  planName: 'Reiwa Plus',
  profileName: 'Demo',
  status: 'ACTIVE',
  isTrial: false,
  url: 'https://example.test/demo',
  deviceLimit: 5,
  trafficLimit: 100,
  trafficUsed: 24.8,
  userRemnaId: 'demo',
  expiresAt: new Date(Date.now() + 86400000 * 30).toISOString(),
};
const kinds = { create: creationEffects, remove: removalEffects };
const profiles = { phone: 'iPhone 15', desktop: 'Desktop Safari', tablet: 'iPad Pro 11' };
const results = [];
function observe() {
  const stages = new Set(),
    hashes = new Set(),
    sizes = new Set();
  let draws = 0,
    visible = 0,
    last = -Infinity;
  const probe = document.createElement('canvas');
  probe.width = 84;
  probe.height = 48;
  const ctx = probe.getContext('2d', { willReadFrequently: true });
  const clear = CanvasRenderingContext2D.prototype.clearRect;
  CanvasRenderingContext2D.prototype.clearRect = function (...args) {
    const c = this.canvas;
    if (c.dataset.motionEffect) {
      draws++;
      if (performance.now() - last >= 85) {
        last = performance.now();
        queueMicrotask(() => {
          if (!c.isConnected || Number(c.style.opacity) < 0.25 || !c.width || !c.height) return;
          ctx.clearRect(0, 0, 84, 48);
          ctx.drawImage(c, 0, 0, 84, 48);
          const data = ctx.getImageData(0, 0, 84, 48).data;
          let count = 0,
            hash = 1;
          for (let i = 3; i < data.length; i += 4) {
            if (data[i] > 18) count++;
            hash = Math.imul(hash, 31) + data[i] + data[i - 1];
          }
          if (count >= 3) {
            visible++;
            hashes.add(hash);
            sizes.add(c.width + 'x' + c.height);
          }
        });
      }
    }
    return clear.apply(this, args);
  };
  new MutationObserver(() => {
    for (const node of document.querySelectorAll('[data-creation-stage],[data-deletion-phase]')) {
      const value = node.dataset.creationStage || node.dataset.deletionPhase;
      if (value) stages.add(value);
    }
  }).observe(document, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['data-creation-stage', 'data-deletion-phase'],
  });
  window.probe = () => ({ draws, visible, frames: hashes.size, sizes: [...sizes], stages: [...stages] });
}
async function test(browser, profile, kind, effect, index) {
  const mobile = profile !== 'desktop';
  const stress = ['particles', 'wind'].includes(effect);
  const page = await browser.newPage({
    ...devices[profiles[profile]],
    serviceWorkers: 'block',
    reducedMotion: 'no-preference',
    locale: 'ru-RU',
  });
  const viewport = page.viewportSize();
  const errors = [];
  page.setDefaultTimeout(13000);
  page.on('pageerror', (err) => errors.push(err.message.slice(0, 120)));
  const config = structuredClone(DEFAULT_PUBLIC_CONFIG),
    studio = defaultStudio();
  studio[kind].effects = [effect];
  studio[kind].durationMs = stress ? 5200 : 2300;
  studio.quality = ['auto', 'high', 'eco'][index % 3];
  Object.assign(config.branding, {
    motionStudio: studio,
    primary: index % 2 ? '#7341ce' : '#159d85',
    cardEffect: index % 2 ? 'NONE' : 'aurora',
    cardGradient:
      index % 2
        ? 'linear-gradient(115deg,#75102b 20%,#843a5e 45%,#221752)'
        : 'radial-gradient(circle at 30% 45%,#a292ca 0%,#123456 90%)',
    subscriptionCardGlass: {
      enabled: index % 2 === 1,
      tint: '#634da4',
      opacity: 0.25,
      blurPx: 10,
      borderOpacity: 0.3,
    },
  });
  let deleted = false,
    deletes = 0;
  const api = {
    '/session': {
      id: 'example',
      name: 'Demo',
      username: 'demo',
      role: 'USER',
      telegramId: null,
      onboardingCompleted: true,
      rulesAccepted: true,
      language: 'ru',
      createdAt: '2026-10-19T13:00:00Z',
      themeMode: index % 2 ? 'light' : 'dark',
    },
    '/public-config': config,
    '/payments/demo-1': {
      paymentId: 'demo-1',
      status: 'COMPLETED',
      purchaseType: 'NEW',
      subscriptionProvisioningStatus: 'READY',
      subscriptionId: sub.id,
      updatedAt: new Date().toISOString(),
    },
    '/devices': { devices: [] },
    '/devices/subscription/fixture': { devices: [] },
    '/add-ons/subscriptions/fixture': { addOns: [] },
    '/activity/add-on-entitlements': { entitlements: [] },
    '/subscription/action-policy': { canBuy: true, canRenew: true },
    '/plans': [],
    '/quests': { quests: [], pointsBalance: 0 },
    '/wheel': { enabled: false },
    '/contests': [],
    '/activity/notifications': { notifications: [], total: 0 },
  };
  try {
    await page.addInitScript(observe);
    if (kind === 'create') {
      const mem = {};
      saveSubscriptionProvisioningReceipt(
        {
          paymentId: 'demo-1',
          purchaseType: 'NEW',
          slotIndex: 0,
          slotIndexSource: 'CHECKOUT',
          phase: 'PROVISIONING',
          motionPlanId: 'vip',
        },
        {
          storage: {
            getItem: (k) => mem[k] ?? null,
            setItem: (k, v) => {
              mem[k] = v;
            },
            removeItem: (k) => delete mem[k],
          },
        },
      );
      await page.addInitScript((values) => {
        for (const [k, v] of Object.entries(values)) sessionStorage.setItem(k, v);
      }, mem);
    }
    await page.route('**/*', async (r) => {
      const url = new URL(r.request().url()),
        k = url.pathname.replace(/^\/api\/v1/, '');
      if (url.origin !== origin) return r.abort();
      if (!url.pathname.startsWith('/api/')) {
        const file = path.resolve(dist, '.' + url.pathname);
        if (!file.startsWith(dist + path.sep)) return r.abort();
        return r.fulfill({
          path: fs.existsSync(file) && fs.statSync(file).isFile() ? file : path.join(dist, 'index.html'),
        });
      }
      if (k === '/subscription/fixture' && r.request().method() === 'DELETE') {
        deletes++;
        await new Promise((resolve) => setTimeout(resolve, 700));
        deleted = true;
        return r.fulfill({ json: { deleted: true } });
      }
      if (k === '/subscriptions/all') return r.fulfill({ json: { subscriptions: deleted ? [] : [sub] } });
      if (k.endsWith('/stream')) return r.fulfill({ status: 204 });
      return r.fulfill({ json: api[k] ?? {} });
    });
    await page.goto(origin + '/dashboard', { waitUntil: 'domcontentloaded' });
    const card = page.locator('[data-carousel-item-key="subscription:fixture"]');
    if (kind === 'remove') {
      await card.waitFor();
      await page.waitForTimeout(320);
      const box = await card.boundingBox();
      await page.mouse.move(box.x + box.width * 0.36, box.y + 94);
      await page.mouse.down();
      await page.waitForTimeout(690);
      await page.mouse.up();
      await page.getByRole('button', { name: 'Да, удалить' }).click();
    }
    if (effect !== 'classic') {
      await page.waitForFunction(
        (id) =>
          document.querySelector('[data-motion-effect]')?.dataset.motionEffect === id &&
          window.probe().visible >= 1,
        effect,
      );
      if (stress) {
        const layer = await page.locator('[data-motion-effect]').elementHandle();
        await page.setViewportSize(
          mobile ? { width: viewport.height, height: viewport.width } : { width: 520, height: 810 },
        );
        await page.waitForFunction(() => window.probe().sizes.length >= 2, undefined, { timeout: 2600 });
        assert(
          await layer.evaluate(
            (el) => el.isConnected && el === document.querySelector('[data-motion-effect]'),
          ),
          'card remounted on resize',
        );
        const paused = await page.evaluate(() => {
          Object.defineProperty(document, 'hidden', { value: true, configurable: true });
          document.dispatchEvent(new Event('visibilitychange'));
          return window.probe().draws;
        });
        await page.waitForTimeout(200);
        assert(
          await layer.evaluate(
            (el) => el.isConnected && el === document.querySelector('[data-motion-effect]'),
          ),
          'card remounted on restore',
        );
        assert.equal(await page.evaluate(() => window.probe().draws), paused);
        await page.evaluate(() => {
          delete document.hidden;
          document.dispatchEvent(new Event('visibilitychange'));
        });
        await page.setViewportSize(viewport);
        await page.waitForFunction((n) => window.probe().draws > n, paused);
        await page.waitForTimeout(200);
        assert(
          await layer.evaluate(
            (el) => el.isConnected && el === document.querySelector('[data-motion-effect]'),
          ),
          'card remounted on return',
        );
        await page.screenshot({ path: path.join(out, profile + '-' + effect + '.png') });
      }
    }
    if (kind === 'create') {
      await card.waitFor();
      assert.equal(await card.evaluate((node) => getComputedStyle(node).visibility), 'visible');
      await page.locator('[data-tour="subscription-actions"]').waitFor();
    } else {
      await card.waitFor({ state: 'detached' });
      assert.equal(deletes, 1);
    }
    await page.locator('[data-motion-effect]').waitFor({ state: 'detached' });
    const stats = await page.evaluate(() => window.probe());
    if (effect === 'classic') assert(stats.stages.length >= 2, JSON.stringify(stats));
    else {
      assert(stats.frames >= 2, 'blank or frozen canvas ' + JSON.stringify(stats));
      if (stress) assert(stats.sizes.length >= 2, 'missing resize ' + JSON.stringify(stats));
    }
    assert.deepEqual(errors, []);
    const item = { profile, kind, effect, quality: studio.quality, ...stats };
    results.push(item);
    console.log('PASS', profile, kind, effect, stats.frames, stats.stages.join(','));
  } catch (err) {
    console.error('FAIL', profile, kind, effect, err.message.slice(0, 280), errors);
    process.exitCode = 1;
  } finally {
    await page.close();
  }
}
(async () => {
  const browser = await webkit.launch({ headless: true });
  try {
    for (const name of (process.env.WEBKIT_PROFILES || 'phone,desktop').split(',')) {
      assert(profiles[name]);
      const list = Object.entries(kinds)
        .flatMap(([kind, catalog]) => catalog.map((effect, index) => [kind, effect, index]))
        .filter(
          ([, id]) => !process.env.WEBKIT_EFFECTS || process.env.WEBKIT_EFFECTS.split(',').includes(id),
        );
      assert(list.length > 0);
      while (list.length) await Promise.all(list.splice(0, 2).map((args) => test(browser, name, ...args)));
    }
  } finally {
    fs.writeFileSync(path.join(out, 'webkit.json'), JSON.stringify(results, null, 2));
    await browser.close();
  }
})();
