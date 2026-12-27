const { webkit, chromium, firefox, devices } = require('playwright-core');
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const { DEFAULT_PUBLIC_CONFIG } = require('../web/src/types/branding.ts');
const { CARD_EFFECT_CATALOG } = require('../web/src/components/reactbits/card-effect-catalog.ts');
const root = path.resolve(process.env.QUALITY_DIST || path.join(__dirname, '../web/dist'));
const out = path.resolve(process.env.QUALITY_REPORT || path.join(__dirname, 'report/backgrounds'));
fs.mkdirSync(out, { recursive: true });
const origin = 'http://127.0.0.1:4331';
const fixture = {
  id: 'sample',
  plan: { id: 'vip', name: 'Reiwa Plus' },
  planName: 'Reiwa Plus',
  profileName: 'Demo',
  status: 'ACTIVE',
  isTrial: false,
  url: 'https://example.test/fixture',
  deviceLimit: 5,
  trafficLimit: 100,
  trafficUsed: 24.8,
  userRemnaId: 'demo',
  expiresAt: new Date(Date.now() + 86400000 * 30).toISOString(),
};
const catalog = Object.keys(CARD_EFFECT_CATALOG);
const profiles = { phone: 'iPhone 15', tablet: 'iPad Pro 11', desktop: 'Desktop Safari' };
const noGL = process.env.DISABLE_GL === '1';
const results = [];
async function measure(b, device, id) {
  const record = { device, id, requires: CARD_EFFECT_CATALOG[id].renderer, errors: [] };
  const p = await b.newPage({
    ...devices[profiles[device]],
    // Firefox supports touch and DPR here, but not mobile viewport emulation.
    ...(process.env.ENGINE === 'firefox' ? {isMobile:false, userAgent:undefined} : {}),
    serviceWorkers: 'block',
    reducedMotion: 'no-preference',
    locale: 'ru-RU',
  });
  p.setDefaultTimeout(9800);
  p.on('pageerror', (err) => record.errors.push(err.message.slice(0, 170)));
  p.on('console', (m) => {
    if (
      /failed to compile|shader error|VALIDATE_STATUS|failed to link|context lost|WebGL: INVALID|not supported|framebuffer incomplete/i.test(
        m.text(),
      )
    )
      record.errors.push(m.text().slice(0, 190));
  });
  const cfg = structuredClone(DEFAULT_PUBLIC_CONFIG),
    slot = catalog.indexOf(id) % 2 === 1;
  const art = {
    cardEffect: id,
    cardEffectOpacity: 0.9,
    cardEffectProps: structuredClone(CARD_EFFECT_CATALOG[id].defaults),
  };
  Object.assign(cfg.branding, {
    cardGradient: 'linear-gradient(115deg,#231637,#154044)',
    cardPattern: null,
    cardEffectsByIndex: slot ? [{ mode: 'override', ...art }] : [],
    ...(slot ? { cardEffect: 'NONE' } : art),
    ...(process.env.PLAN_ASSIGNMENTS === '1' ? {
      cardEffect: 'NONE',
      cardEffectsByIndex: [{ mode: 'override', cardEffect: 'NONE', cardEffectProps: {}, cardEffectOpacity: 1 }],
      planCardStyles: { vip: { cardEffect: 'silk', subscriptionEffect: art } },
    } : {}),
  });
  const api = {
    '/public-config': cfg,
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
      themeMode: 'dark',
    },
    '/subscriptions/all': { subscriptions: [fixture] },
    '/devices': { devices: [] },
    '/devices/subscription/sample': { devices: [] },
    '/add-ons/subscriptions/sample': { addOns: [] },
    '/activity/add-on-entitlements': { entitlements: [] },
    '/subscription/action-policy': { canBuy: true, canRenew: true },
    '/plans': [],
    '/quests': { quests: [], pointsBalance: 0 },
    '/wheel': { enabled: false },
    '/contests': [],
    '/activity/notifications': { notifications: [], total: 0 },
  };
  await p.route('**/*', async (r) => {
    const u = new URL(r.request().url()),
      k = u.pathname.replace(/^\/api\/v1/, '');
    if (u.origin !== origin) return r.abort();
    if (!u.pathname.startsWith('/api/')) {
      const file = path.resolve(root, '.' + u.pathname);
      if (!file.startsWith(root + path.sep)) return r.abort();
      return r.fulfill({
        path: fs.existsSync(file) && fs.statSync(file).isFile() ? file : path.join(root, 'index.html'),
      });
    }
    if (k.endsWith('/stream')) return r.fulfill({ status: 204 });
    return r.fulfill({ json: api[k] ?? {} });
  });
  await p.addInitScript((disableGL) => {
    if (disableGL) {
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (name, ...args) {
        return name.includes('webgl') ? null : get.call(this, name, ...args);
      };
    }
    window.draws = 0;
    for (const cls of [
      window.WebGLRenderingContext,
      window.WebGL2RenderingContext,
      window.CanvasRenderingContext2D,
    ]) {
      if (!cls) continue;
      for (const name of [
        'drawArrays',
        'drawElements',
        'drawArraysInstanced',
        'drawElementsInstanced',
        'clearRect',
        'putImageData',
      ]) {
        const fn = cls.prototype[name];
        if (fn)
          cls.prototype[name] = function (...args) {
            if (this.canvas?.closest?.('[data-card-effect-renderer]')) window.draws++;
            return fn.apply(this, args);
          };
      }
    }
  }, noGL);
  try {
    await p.goto(origin + '/dashboard', { waitUntil: 'domcontentloaded' });
    const layer = p.locator('[data-card-effect-source="' + id + '"]').first();
    await layer.waitFor();
    const ready = async () =>
      p.waitForFunction((id) => {
        const e = document.querySelector('[data-card-effect-source="' + id + '"]');
        return e?.dataset.cardEffectReady === 'true' && getComputedStyle(e).opacity >= 0.99;
      }, id);
    await ready();
    await p.evaluate(() => document.fonts.ready);
    const box = await layer.boundingBox();
    assert(box && box.width > 120 && box.height > 100);
    const snap = () => p.screenshot({ clip: box, scale: 'css' });
    // The canvas watchdog runs after 1.2s. A first good frame can hide
    // an unwanted swap to fallback, so sample after it has fired.
    await p.waitForTimeout(1350);
    const a = await snap();
    const before = await p.evaluate(() => window.draws);
    await p.waitForTimeout(520);
    const b2 = await snap();
    record.mode = await layer.getAttribute('data-card-effect-runtime');
    record.draws = (await p.evaluate(() => window.draws)) - before;
    const compare = async (first, second) =>
      p.evaluate(
        async (files) => {
          const [m, n] = await Promise.all(
            files.map(async (file) => {
              const i = new Image();
              i.src = 'data:image/png;base64,' + file;
              await i.decode();
              const c = document.createElement('canvas');
              c.width = i.width;
              c.height = i.height;
              const ctx = c.getContext('2d');
              ctx.drawImage(i, 0, 0);
              return ctx.getImageData(0, 0, i.width, i.height).data;
            }),
          );
          let count = 0;
          for (let i = 0; i < m.length; i += 4)
            if (Math.abs(m[i] - n[i]) + Math.abs(m[i + 1] - n[i + 1]) + Math.abs(m[i + 2] - n[i + 2]) > 3)
              count++;
          return count;
        },
        [first.toString('base64'), second.toString('base64')],
      );
    record.changed = await compare(a, b2);
    if (record.changed < 5) {
      await p.mouse.move(box.x + box.width * 0.22, box.y + 55);
      await p.mouse.move(box.x + box.width * 0.7, box.y + 92, { steps: 10 });
      await p.waitForTimeout(330);
      record.interactive = await compare(a, await snap());
    }
    const name = path.join(out, device + '-' + id);
    fs.writeFileSync(name + '.png', b2);
    if (process.env.GALLERY_FRAMES === '1' && record.mode === 'native') {
      // Capture the real renderer, excluding fixture text and watermarks.
      const css = await p.addStyleTag({ content:
        '[data-subscription-card-artwork] {border-radius:0!important} ' +
        '[data-subscription-card-artwork] > :not([data-card-effect-source],[data-subscription-card-layer]) { opacity:0!important }',
      });
      await p.screenshot({clip:box, scale:'css', type:'jpeg', quality:85, path: name + '.jpg'});
      await css.evaluate((node) => node.remove());
    }
    await layer.evaluate((el) => (el.style.visibility = 'hidden'));
    record.painted = await compare(b2, await snap());
    await layer.evaluate((el) => el.style.removeProperty('visibility'));
    if (
      process.env.RESUME_ALL === '1' ||
      ['aurora', 'waves', 'snowfall', 'paperMesh', 'globe', 'particleSphere'].includes(id)
    ) {
      await p.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
        Object.defineProperty(document, 'hidden', { value: true, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await p.waitForTimeout(220);
      await p.evaluate(() => {
        delete document.visibilityState;
        delete document.hidden;
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await ready();
      await p.waitForTimeout(230);
      const frame = await snap();
      await p.waitForTimeout(450);
      record.resume = await compare(frame, await snap());
      if (record.resume <= 4) {
        // Some looping SVG tracks begin at rest and have staggered delays.
        await p.waitForTimeout(1400);
        record.resume = await compare(frame, await snap());
      }
      assert.equal(
        await layer.getAttribute('data-card-effect-runtime'),
        record.mode,
        'renderer changed on resume',
      );
    }
    if (noGL && record.requires !== 'canvas2d') assert.equal(record.mode, 'css-fallback');
    if (record.requires === 'canvas2d' || process.env.REQUIRE_NATIVE === '1')
      assert.equal(record.mode, 'native');
    assert(record.painted > 4, 'blank');
    assert(record.changed > 4 || record.interactive > 4, 'static');
    if (record.resume !== undefined) assert(record.resume > 4, 'stopped after resume');
    assert.equal(record.errors.length, 0, 'renderer error');
  } catch (e) {
    record.error = e.message.slice(0, 150);
  } finally {
    results.push(record);
    fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(results, null, 2));
    console.log(
      record.error ? 'FAIL' : 'PASS',
      device,
      id,
      record.mode,
      record.changed,
      record.painted,
      record.resume,
      record.error ?? '',
      record.errors[0] ?? '',
    );
    if (record.error) process.exitCode = 1;
    await p.close();
  }
}
(async () => {
  const name = process.env.ENGINE || 'webkit';
  const b = await { webkit, firefox, chromium }[name].launch({
    headless: true,
    ...(name === 'chromium' ? { channel: 'chrome' } : {}),
  });
  try {
    for (const device of (process.env.WEBKIT_PROFILES || 'phone,desktop').split(',')) {
      const list = catalog.filter(
        (k) => !process.env.WEBKIT_EFFECTS || process.env.WEBKIT_EFFECTS.split(',').includes(k),
      );
      assert(profiles[device] && list.length);
      while (list.length)
        await Promise.all(list.splice(0, Number(process.env.JOBS) || 2).map((id) => measure(b, device, id)));
    }
  } finally {
    await b.close();
  }
})();
