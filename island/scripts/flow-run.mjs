// Title -> stage map -> Crystal Caves (or Ember Hollow / Frostpeak Summit / Shadow Forest / Sunken Archive with STAGE=ember|frost|forest|archive) with the autopilot -> summary -> title, three round trips.
// node scripts/flow-run.mjs <dev-server-url> [screenshot-prefix]
// A stage that is not released yet is opened for this browser only.
// SIZE=832x312 plays on a touch screen of that size, ROUNDS=1 shortens the run.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const pw = require(process.env.PLAYWRIGHT_DIR ?? 'playwright');
const base = (process.argv[2] ?? process.env.BASE ?? 'http://localhost:5180').replace(/\/+$/, '');
const prefix = process.argv[3] ?? '.cache/flow/flow';
const touch = !!process.env.SIZE;
const [width, height] = (process.env.SIZE ?? '1280x720').split('x').map(Number);
const rounds = Number(process.env.ROUNDS ?? 3);
const journey = ['meadow', 'caves', 'ember', 'frost', 'forest', 'archive'];
const targetStage = journey.indexOf(process.env.STAGE) > 0 ? process.env.STAGE : 'caves';

const cache = path.join(os.homedir(), '.cache/ms-playwright');
const dir = fs
  .readdirSync(cache)
  .filter((d) => /^chromium-\d+$/.test(d))
  .sort()
  .at(-1);
const executablePath = process.env.CHROME ?? path.join(cache, dir, 'chrome-linux64/chrome');
const browser = await pw.chromium.launch({
  executablePath,
  headless: true,
  args: [
    '--use-angle=vulkan',
    '--enable-features=Vulkan',
    '--ignore-gpu-blocklist',
    '--autoplay-policy=no-user-gesture-required',
    '--js-flags=--expose-gc',
  ],
});
fs.mkdirSync(path.dirname(prefix), { recursive: true });
const timeoutId = setTimeout(() => {
  console.log('TIMEOUT');
  process.exit(2);
}, 900000);
timeoutId.unref();

const errors = [];
const context = await browser.newContext({
  viewport: { width, height },
  isMobile: touch,
  hasTouch: touch,
  deviceScaleFactor: touch ? 2 : 1,
});
// Keep the dev server's HMR from reloading the page while other files are being edited.
await context.addInitScript(() => {
  class QuietWebSocket extends window.EventTarget {
    constructor(url) {
      super();
      this.url = url;
      this.readyState = 1;
      setTimeout(() => this.dispatchEvent(new window.Event('open')), 0);
    }
    send() {}
    close() {
      this.readyState = 3;
    }
  }
  Object.defineProperty(window, 'WebSocket', { value: QuietWebSocket, writable: true, configurable: true });
});
const page = await context.newPage();
await page.route(/\/src\/game\/stages\/index\.ts/, async (route) => {
  const response = await route.fetch();
  const body = await response.text();
  const released = `RELEASED_STAGES = ${JSON.stringify(journey.slice(0, journey.indexOf(targetStage) + 1))}`;
  const longer = body.includes(`"${targetStage}"]`) || body.includes(`'${targetStage}']`);
  await route.fulfill({ response, body: longer ? body : body.replace(/RELEASED_STAGES = \[[^\]]*\]/, released) });
});
const cdp = await context.newCDPSession(page);
await cdp.send('Performance.enable').catch(() => {});

page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 300)}`);
});
page.on('pageerror', (e) => errors.push(`pageerror: ${(e.stack ?? e.message).slice(0, 500)}`));
page.on('response', (r) => {
  if (r.status() >= 400) errors.push(`http ${r.status()}: ${r.url()}`);
});

const press = (locator) => (touch ? locator.tap() : locator.click());
const sleep = (ms) => page.waitForTimeout(ms);
let shot = 0;
const snap = async (name) => {
  const file = `${prefix}-${String(shot++).padStart(2, '0')}-${name}.png`;
  await page.screenshot({ path: file });
  return file;
};
const state = () => page.evaluate(() => window.__game?.state?.() ?? null);
const waitState = async (fn, timeoutMs, label) => {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const s = await state();
    if (s && fn(s)) return s;
    if (Date.now() > end) {
      throw new Error(`timeout waiting for ${label}: ${JSON.stringify(s)?.slice(0, 500)}`);
    }
    await sleep(120);
  }
};
const memory = async () => {
  await page.evaluate(() => window.gc?.());
  await cdp.send('HeapProfiler.collectGarbage').catch(() => {});
  await sleep(120);
  const metrics = await cdp.send('Performance.getMetrics').catch(() => ({ metrics: [] }));
  const map = Object.fromEntries(metrics.metrics.map((m) => [m.name, m.value]));
  const heap = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? 0);
  return {
    heapMB: Number((heap / (1024 * 1024)).toFixed(2)),
    nodes: Math.round(map.Nodes ?? 0),
    listeners: Math.round(map.JSEventListeners ?? 0),
    documents: Math.round(map.Documents ?? 0),
  };
};

/** The autopilot skips the stories, the ending among them. */
const watchEnding = async () => {
  await page.evaluate(() => window.__game.autopilot(false));
  const ending = page.locator('[data-testid="ending"]');
  const friend = page.locator('[data-testid="boon-card-0"]');
  for (let i = 0; i < 40 && !(await ending.isVisible()); i++) {
    await sleep(250);
    if (await friend.isVisible()) await press(friend);
  }
  await ending.waitFor({ state: 'visible', timeout: 15000 });
  for (let i = 0; i < 40 && (await ending.isVisible()); i++) {
    await sleep(700);
    if (i < 7) await snap(`the-end-${i + 1}`);
    const again = page.locator('.ending-button');
    if (!touch) await page.keyboard.press('Enter');
    else if (await again.isVisible()) await again.tap();
    else await page.touchscreen.tap(width / 2, height / 2);
  }
  await ending.waitFor({ state: 'hidden', timeout: 5000 });
};

try {
  await page.goto(`${base}/index.html`);
  await page.evaluate(
    (before) => {
      localStorage.clear();
      localStorage.setItem(
        'arcane-familiars-island-save-v1',
        JSON.stringify({
          tamed: [],
          team: ['cinderKit', 'cometPup', 'rippleDrake'],
          bestSeconds: null,
          tutorialDone: true,
          settings: { music: 0.7, sfx: 0.85, shake: true, quality: 'high', aim: 'auto' },
        })
      );
      localStorage.setItem(
        'arcane-familiars-island-stages-v1',
        JSON.stringify({
          stages: Object.fromEntries(before.map((id, i) => [id, { cleared: true, bestSeconds: 100 * (i + 1) }])),
          tamed: [],
          combos: [],
          storySeen: [],
          lastStage: 'meadow',
        })
      );
    },
    journey.slice(0, journey.indexOf(targetStage))
  );
  await page.reload();
  await page.locator('[data-testid="gate-screen"]').waitFor({ state: 'visible', timeout: 45000 });
  await sleep(700);
  if (touch) await page.touchscreen.tap(width / 2, height / 2);
  else await page.keyboard.press('KeyX');
  await page.locator('[data-testid="title-play"]').waitFor({ state: 'visible', timeout: 30000 });
  await sleep(900);
  await snap('title');

  const roundTrips = [];
  for (let round = 0; round < rounds; round++) {
    const startRound = Date.now();
    await press(page.locator('[data-testid="title-play"]'));
    await page.locator('[data-testid="stage-map"]').waitFor({ state: 'visible', timeout: 15000 });
    await sleep(500);
    if (round === 0) await snap('stage-map');
    const node = page.locator(`[data-testid="map-node-${targetStage}"]`);
    if (await node.count()) {
      await press(node);
    } else {
      // The stage is not released on this build: go straight to it in dev.
      await page.goto(`${base}/index.html?stage=${targetStage}&skip=0&story=1`);
    }
    await sleep(350);
    if (await page.locator('[data-testid="team-screen"]').isVisible()) {
      const startBtn = page.locator('[data-testid="team-start"]');
      if (await startBtn.isEnabled()) {
        if (round === 1) await snap('team-select');
        await press(startBtn);
      }
    }
    // The opening comes up once the stage is loaded, or not at all.
    const storyScreen = page.locator('[data-testid="story-screen"]');
    for (let i = 0; i < 200 && !(await storyScreen.isVisible()); i++) {
      const s = await state();
      if (s?.mode === 'playing' && s.stage === targetStage) break;
      await sleep(120);
    }
    const storyShown = await page.locator('[data-testid="story-screen"]').isVisible();
    if (storyShown) {
      await sleep(500);
      await snap('opening-story');
      if (touch) {
        for (let i = 0; i < 10 && (await page.locator('[data-testid="story-screen"]').isVisible()); i++) {
          await page.touchscreen.tap(width / 2, height / 2);
          await sleep(600);
        }
      } else await page.keyboard.press('Escape');
    }
    await waitState((s) => s.mode === 'playing' && s.stage === targetStage, 30000, `${targetStage} playing`);
    await waitState((s) => s.bridgeOpen?.[0] === true || s.director === 'combat', 6000, 'bridge open').catch(() => {});
    await sleep(650);
    await snap(`${targetStage}-start-${round + 1}`);
    await page.evaluate(() => {
      window.__game.autopilot(true);
      window.__game.god(true);
      window.__game.timescale(8);
    });
    const seen = new Set();
    let summarySeen = false;
    const end = Date.now() + 300000;
    while (Date.now() < end) {
      const s = await state();
      if (!s) break;
      const summaryVisible = await page
        .locator('[data-testid="summary-title"]')
        .isVisible()
        .catch(() => false);
      if (summaryVisible) {
        summarySeen = true;
        break;
      }
      const key =
        s.mode === 'ending'
          ? 'ending'
          : s.director === 'boss'
            ? 'boss'
            : s.islet >= 1 && s.director === 'combat'
              ? `arena-${s.islet}`
              : null;
      if (key && !seen.has(key)) {
        seen.add(key);
        console.log(`round ${round + 1}: ${key} at ${((Date.now() - startRound) / 1000).toFixed(1)}s`);
        await sleep(450);
        await snap(`${targetStage}-${key}-${round + 1}`);
        if (key === 'ending' && targetStage === 'archive' && round === 0) await watchEnding();
      }
      await sleep(150);
    }
    if (!summarySeen) throw new Error(`no summary in round ${round + 1}`);
    await sleep(900);
    const summaryText = await page.evaluate(
      () =>
        document.querySelector('[data-testid="summary-screen"]')?.textContent?.replace(/\s+/g, ' ').slice(0, 400) ?? ''
    );
    await snap(`summary-${round + 1}`);
    const mem = await memory();
    await page.evaluate(() => window.__game.autopilot(false));
    await press(page.locator('[data-testid="summary-title"]'));
    await page.locator('[data-testid="title-play"]').waitFor({ state: 'visible', timeout: 30000 });
    await sleep(900);
    const t = await state();
    await snap(`title-return-${round + 1}`);
    roundTrips.push({ round: round + 1, summaryText, memory: mem, titleStage: t?.stage, titleMode: t?.mode });
    console.log(`round ${round + 1}:`, JSON.stringify({ memory: mem, titleStage: t?.stage, titleMode: t?.mode }));
  }
  console.log(
    'SUMMARY:',
    JSON.stringify(roundTrips.map((r) => ({ round: r.round, memory: r.memory, titleStage: r.titleStage })))
  );
  console.log(errors.length ? `ERRORS ${JSON.stringify(errors)}` : 'NO CONSOLE ERRORS');
  const first = roundTrips[0].memory.heapMB;
  const last = roundTrips[roundTrips.length - 1].memory.heapMB;
  if (last > first * 1.75 + 12) {
    console.log(`MEMORY GREW first=${first}MB last=${last}MB`);
    process.exitCode = 1;
  }
  if (errors.length) process.exitCode = 1;
} catch (err) {
  console.log('FLOW FAILED:', err?.message ?? err);
  console.log(errors.length ? `ERRORS ${JSON.stringify(errors)}` : 'no console errors');
  await snap('failure').catch(() => {});
  process.exitCode = 1;
} finally {
  await browser.close();
}
