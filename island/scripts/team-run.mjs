// Real-browser check: first unlock, team screen by keyboard only, wild team in play, team remembered.
// PLAYWRIGHT_DIR=... node scripts/team-run.mjs <dev-server-url> <screenshot-prefix>
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const require = createRequire(import.meta.url);
const pw = require(process.env.PLAYWRIGHT_DIR ?? 'playwright');
const [base, prefix] = process.argv.slice(2);
const cache = path.join(os.homedir(), '.cache/ms-playwright');
const dir = fs
  .readdirSync(cache)
  .filter((d) => /^chromium-\d+$/.test(d))
  .sort()
  .at(-1);
const browser = await pw.chromium.launch({
  executablePath: path.join(cache, dir, 'chrome-linux64/chrome'),
  headless: true,
  args: [
    '--use-angle=vulkan',
    '--enable-features=Vulkan',
    '--ignore-gpu-blocklist',
    '--autoplay-policy=no-user-gesture-required',
  ],
});
setTimeout(() => {
  console.log('TIMEOUT');
  process.exit(2);
}, 110000).unref();
const errors = [];
const stageLead = ['caves', 'ember', 'frost', 'forest', 'archive'].includes(process.env.STAGE)
  ? `stage=${process.env.STAGE}`
  : '';
const withStage = (q) => `index.html?${[stageLead, q].filter(Boolean).join('&')}`;
const t0 = Date.now();
async function part(run) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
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
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  const id = (t) => page.locator(`[data-testid="${t}"]`);
  const snap = (n) => page.screenshot({ path: `${prefix}-${n}.png` });
  const ok = (name, pass, info = '') => {
    console.log(`${((Date.now() - t0) / 1000).toFixed(0)}s ${pass ? 'PASS' : 'FAIL'} ${name} ${info}`);
    if (!pass) errors.push(name);
  };
  const state = () =>
    page.evaluate(() => {
      const s = window.__game.state();
      return { mode: s.mode, team: s.team, tamed: s.tamed };
    });
  const KEY = 'arcane-familiars-island-save-v1';
  const gate = async () => {
    await page.locator('.gate-layer').waitFor({ state: 'visible', timeout: 30000 });
    await page.waitForTimeout(800);
    await page.keyboard.press('KeyX');
    await id('title-play').waitFor({ state: 'visible' });
    await page.waitForTimeout(700);
  };
  const start = async () => {
    await page.waitForFunction(() => window.__game?.state?.()?.mode === 'playing', null, { timeout: 10000 });
    return state();
  };
  const seed = async (tamed) => {
    await page.goto(`${base}/${stageLead ? withStage('') : 'index.html'}`);
    await page.evaluate(
      ([k, t]) => localStorage.setItem(k, JSON.stringify({ tamed: t, tutorialDone: true })),
      [KEY, tamed]
    );
    await page.reload();
    await gate();
  };
  await run({ page, id, snap, ok, state, KEY, gate, start, seed });
}
const unlockFlow = async ({ page, id, snap, ok, state, start, seed }) => {
  await seed([]);
  await id('title-play').focus();
  await page.keyboard.press('Enter');
  let s = await start();
  ok(
    'no unlocks: Play starts at once with the starters',
    s.team.join() === 'cinderKit,cometPup,rippleDrake',
    s.team.join()
  );
  await page.goto(`${base}/${stageLead ? withStage('skip=4') : 'index.html?skip=4'}`);
  await start();
  await page.evaluate(() => {
    __game.debugTame('zephyrPip');
    __game.autopilot(true);
    __game.god(true);
    __game.timescale(8);
  });
  await id('summary-play-again').waitFor({ state: 'visible', timeout: 90000 });
  await page.waitForTimeout(1200);
  await snap('summary');
  s = await state();
  ok('run unlocked something', s.tamed.length > 0, s.tamed.join());
  await page.evaluate(() => {
    __game.autopilot(false);
    __game.god(false);
    __game.timescale(1);
  });
  await id('summary-play-again').focus();
  await page.keyboard.press('Enter');
  await id('team-start').waitFor({ state: 'visible', timeout: 8000 });
  await page.waitForTimeout(700);
  await snap('select');
  ok('Play again after an unlock opens the team screen', true);
  await page.keyboard.press('Escape');
  await id('title-play').waitFor({ state: 'visible', timeout: 8000 });
  ok('Esc returns to the title', true);
};
const wildTeam = async ({ page, id, snap, ok, KEY, gate, start, seed }) => {
  await seed(['fernhop', 'zephyrPip', 'honeyguard']);
  let s;
  await id('title-play').focus();
  await page.keyboard.press('Enter');
  await id('team-start').waitFor({ state: 'visible', timeout: 8000 });
  await page.waitForTimeout(500);
  for (const key of ['ArrowLeft', 'ArrowDown']) {
    await page.keyboard.press(key);
    await page.waitForTimeout(80);
  }
  for (const key of ['Digit1', 'ArrowRight', 'Digit2', 'ArrowRight', 'Digit3']) {
    await page.keyboard.press(key);
    await page.waitForTimeout(120);
  }
  await snap('wild-team');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  s = await start();
  await page.waitForTimeout(1500);
  await snap('wild-start');
  ok('keyboard-picked wild team plays', s.team.join() === 'fernhop,zephyrPip,honeyguard', s.team.join());
  for (const [key, name] of [
    ['KeyK', 'fern-k'],
    ['Digit2', 'zephyr'],
    ['KeyL', 'zephyr-l'],
    ['Digit3', 'honey'],
    ['KeyL', 'honey-l'],
  ]) {
    await page.keyboard.press(key);
    await page.waitForTimeout(450);
    if (name.includes('-')) await snap(name);
    await page.waitForTimeout(500);
  }
  await page.keyboard.press('Escape');
  await page.waitForTimeout(600);
  await snap('pause');
  await page.reload();
  await gate();
  const team = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).team, KEY);
  ok('team remembered after reload', team.join() === 'fernhop,zephyrPip,honeyguard', team.join());
};
const results = await Promise.allSettled([part(unlockFlow), part(wildTeam)]);
for (const r of results) if (r.status === 'rejected') errors.push(String(r.reason).slice(0, 400));
await browser.close();
console.log(errors.length ? `FAILED ${JSON.stringify(errors)}` : 'ALL OK');
process.exitCode = errors.length ? 1 : 0;
