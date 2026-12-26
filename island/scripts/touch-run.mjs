// Real-touch phone run: gate -> title -> full tutorial (move, attack, abilities, dodge, react, tame) -> first fight.
// PLAYWRIGHT_DIR=... node scripts/touch-run.mjs <base-url> <screenshot-prefix>   (SIZE=667x375 checks another phone)
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const pw = require(process.env.PLAYWRIGHT_DIR ?? 'playwright');
const [base, prefixArg] = process.argv.slice(2);
if (!base || !prefixArg) {
  console.error('usage: node scripts/touch-run.mjs <base-url> <screenshot-prefix>');
  process.exit(2);
}
const prefixDir = path.dirname(prefixArg);
if (prefixDir && prefixDir !== '.') fs.mkdirSync(prefixDir, { recursive: true });

const [W, H] = (process.env.SIZE ?? '844x390').split('x').map(Number);

const cache = path.join(os.homedir(), '.cache/ms-playwright');
const chromeDir = fs
  .readdirSync(cache)
  .filter((d) => /^chromium-\d+$/.test(d))
  .sort()
  .at(-1);
const browser = await pw.chromium.launch({
  executablePath: path.join(cache, chromeDir, 'chrome-linux64/chrome'),
  headless: true,
  args: [
    '--use-angle=vulkan',
    '--enable-features=Vulkan',
    '--ignore-gpu-blocklist',
    '--autoplay-policy=no-user-gesture-required',
  ],
});

const errors = [];
const stageQuery = ['caves', 'ember', 'frost', 'forest', 'archive'].includes(process.env.STAGE)
  ? `&stage=${process.env.STAGE}`
  : '';
const t0 = Date.now();
const stamp = () => `${((Date.now() - t0) / 1000).toFixed(1)}s`;
const ok = (name, pass, info = '') => {
  console.log(`${stamp()} ${pass ? 'PASS' : 'FAIL'} ${name}${info ? ` — ${info}` : ''}`);
  if (!pass) errors.push(name);
};
const timeoutId = setTimeout(() => {
  console.log(`${stamp()} FAIL overall timeout`);
  errors.push('timeout');
  browser.close().finally(() => process.exit(2));
}, 80000);
timeoutId.unref();

const context = await browser.newContext({
  viewport: { width: W, height: H },
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 2,
});
const page = await context.newPage();
await page.addInitScript(() => {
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
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 180)}`);
});
const cdp = await context.newCDPSession(page);

// --- real CDP touch input with tracking of several simultaneous touch points ---
const active = new Map();
let nextTouchId = 1;
const touchPointsFor = (ids) =>
  ids.map((id) => {
    const p = active.get(id);
    return { x: Math.round(p.x), y: Math.round(p.y), id, radiusX: 4, radiusY: 4, force: 1 };
  });
async function touchStart(x, y, id = nextTouchId++) {
  active.set(id, { x, y });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: touchPointsFor([...active.keys()]) });
  return id;
}
async function touchMove(id, x, y) {
  const p = active.get(id);
  if (!p) return;
  p.x = x;
  p.y = y;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: touchPointsFor([...active.keys()]) });
}
async function touchEnd(id) {
  const p = active.get(id);
  if (!p) return;
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchEnd',
    touchPoints: [{ x: Math.round(p.x), y: Math.round(p.y), id, radiusX: 4, radiusY: 4, force: 1 }],
  });
  active.delete(id);
}
async function tap(x, y, hold = 55) {
  const id = await touchStart(x, y);
  await page.waitForTimeout(hold);
  await touchEnd(id);
}
async function center(selector) {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`missing ${selector}`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, w: box.width, h: box.height };
}
async function tapSelector(selector, hold = 55) {
  const c = await center(selector);
  await tap(c.x, c.y, hold);
}
async function snap(name) {
  await page.screenshot({ path: `${prefixArg}-${name}.png` });
}
const state = () =>
  page.evaluate(() => {
    const s = window.__game?.state?.();
    if (!s || !s.heroes) return s;
    const hero = s.heroes[s.activeIndex ?? 0];
    return {
      mode: s.mode,
      islet: s.islet,
      director: s.director,
      time: s.time,
      activeIndex: s.activeIndex,
      team: s.team,
      heroes: s.heroes,
      enemies: s.enemies,
      x: hero?.x,
      z: hero?.z,
      tutorialActive: s.tutorialActive,
      tutorial: s.tutorial,
      tutorialDone: s.tutorialDone,
      combo: s.combo,
    };
  });
const wait = (ms) => page.waitForTimeout(ms);
async function waitFor(fn, timeout = 8000, interval = 80) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const value = await fn();
    if (value) return value;
    await wait(interval);
  }
  return null;
}

// stick origin in the left 45% clear of portraits and hint
const STICK = { x: 140, y: 250, radius: 40 };
let stickId = null;
let stickOrigin = STICK;
async function stickTo(dx, dz) {
  const len = Math.hypot(dx, dz);
  if (len < 0.001) {
    await releaseStick();
    return;
  }
  const nx = dx / len;
  const nz = dz / len;
  if (stickId === null) {
    stickOrigin = STICK;
    stickId = await touchStart(stickOrigin.x, stickOrigin.y);
  }
  await touchMove(stickId, stickOrigin.x + nx * STICK.radius, stickOrigin.y + nz * STICK.radius);
}
async function releaseStick() {
  if (stickId === null) return;
  const id = stickId;
  stickId = null;
  await touchEnd(id);
}

let failed = false;
try {
  await page.goto(`${base}/index.html?seed=17${stageQuery}`);
  await page.locator('.gate-layer').waitFor({ state: 'visible', timeout: 30000 });
  await wait(700);
  const touchMode = await waitFor(async () => (await page.locator('.af-ui.is-touch').count()) === 1, 10000);
  ok('touch mode detected at start', !!touchMode);
  await snap('gate');

  // Gate: tap anywhere.
  await tap(300, 200);
  await page.locator('[data-testid="title-play"]').waitFor({ state: 'visible', timeout: 12000 });
  await wait(600);
  ok('gate dismissed by touch, title shown', true);
  await snap('title');

  // Play starts the tutorial (fresh save).
  await tapSelector('[data-testid="title-play"]');
  await page.waitForFunction(() => window.__game?.state?.()?.tutorialActive === true, null, { timeout: 12000 });
  await wait(900);
  let s = await state();
  ok('title Play starts tutorial', s.tutorial?.step === 'move', `step=${s.tutorial?.step}`);
  await snap('tutorial-move');

  // --- MOVE: drive the floating stick to both markers ---
  {
    const start = Date.now();
    let reached = 0;
    while (Date.now() - start < 10000) {
      s = await state();
      if (!s.tutorial || s.tutorial.step !== 'move') break;
      const markers = s.tutorial.markers || [];
      const next = markers.find((m) => !m.reached);
      if (!next) {
        await releaseStick();
        await wait(120);
        continue;
      }
      const dx = next.x - s.x;
      const dz = next.z - s.z;
      if (Math.hypot(dx, dz) < 0.25) {
        await releaseStick();
        await wait(80);
        continue;
      }
      await stickTo(dx, dz);
      await wait(45);
      const now = await state();
      const done = (now.tutorial?.markers || []).filter((m) => m.reached).length;
      if (done !== reached) reached = done;
    }
    await releaseStick();
    const moved = await waitFor(async () => {
      const n = await state();
      return n.tutorial && n.tutorial.step !== 'move' ? n : null;
    }, 4000);
    ok('tutorial move with thumb stick', !!moved, moved ? `next=${moved.tutorial.step}` : 'timed out');
    await wait(350);
    await snap('tutorial-attack');
  }

  // --- ATTACK: hold the Attack button ---
  {
    const attack = await center('[data-testid="touch-attack"]');
    const attackId = await touchStart(attack.x, attack.y);
    await wait(180);
    const held = await page.evaluate(() => window.__game.state().heroes[window.__game.state().activeIndex].attacking);
    const advanced = await waitFor(async () => {
      const n = await state();
      return n.tutorial && n.tutorial.step !== 'attack' ? n : null;
    }, 9000);
    await touchEnd(attackId);
    ok('tutorial attack by holding Attack', !!advanced, advanced ? `next=${advanced.tutorial.step}` : `held=${held}`);
    await wait(350);
  }

  // --- ABILITIES: tap Q and E skill buttons ---
  {
    const q = await center('[data-testid="hud-ability-q"]');
    const e = await center('[data-testid="hud-ability-e"]');
    await waitFor(async () => {
      const n = await state();
      return n.tutorial?.step === 'abilities';
    }, 4000);
    await wait(250);
    await tap(q.x, q.y, 70);
    await wait(180);
    await tap(e.x, e.y, 70);
    const advanced = await waitFor(async () => {
      const n = await state();
      return n.tutorial && n.tutorial.step !== 'abilities' ? n : null;
    }, 6000);
    ok(
      'tutorial abilities by tapping both skills',
      !!advanced,
      advanced ? `next=${advanced.tutorial.step}` : 'timed out'
    );
    await wait(350);
  }

  // --- SWAP: tap the other two portraits ---
  {
    await waitFor(async () => (await state()).tutorial?.step === 'swap', 5000);
    await snap('tutorial-swap');
    for (const slot of [1, 2]) {
      const med = await center(`.hero-med[data-slot="${slot}"]`);
      await tap(med.x, med.y, 60);
      await wait(500);
    }
    const advanced = await waitFor(async () => (await state()).tutorial?.step === 'dodge', 5000);
    ok('tutorial swap by tapping portraits', !!advanced);
  }

  // --- DODGE: tap Dodge inside the telegraph window ---
  {
    await waitFor(async () => (await state()).tutorial?.step === 'dodge', 5000);
    const dodge = await center('[data-testid="hud-dodge"]');
    let dodged = false;
    const start = Date.now();
    let attempts = 0;
    while (Date.now() - start < 12000 && !dodged) {
      const n = await state();
      if (!n.tutorial || n.tutorial.step !== 'dodge') {
        dodged = true;
        break;
      }
      if (n.tutorial.spanPhase === 'telegraph' && n.tutorial.spanT >= n.tutorial.spanDur - 0.45) {
        await tap(dodge.x, dodge.y, 55);
        attempts++;
        await wait(180);
      } else {
        await wait(35);
      }
    }
    ok('tutorial dodge by tapping Dodge', dodged, `attempts=${attempts}`);
    await wait(400);
    await snap('tutorial-react');
  }

  // --- REACT: hit, tap a different familiar portrait, hit again until all three pairs reacted ---
  {
    await waitFor(async () => (await state()).tutorial?.step === 'react', 5000);
    const attack = await center('[data-testid="touch-attack"]');
    let attackId = null;
    const setAttack = async (on) => {
      if (on && attackId === null) attackId = await touchStart(attack.x, attack.y);
      if (!on && attackId !== null) {
        await touchEnd(attackId);
        attackId = null;
        await wait(60);
      }
    };
    let swaps = 0;
    const start = Date.now();
    let lastProgress = -1;
    let lastMark = null;
    while (Date.now() - start < 30000) {
      s = await state();
      if (!s.tutorial || s.tutorial.step !== 'react') break;
      if (s.tutorial.progress !== lastProgress) {
        lastProgress = s.tutorial.progress;
      }
      const mark = s.tutorial.training?.mark ?? null;
      if (mark !== lastMark) lastMark = mark;
      const active = s.heroes[s.activeIndex];
      if (!mark) {
        await setAttack(true);
        await wait(70);
        continue;
      }
      if (mark === active.element) {
        await setAttack(false);
        // Going round the team in order sets off all three pairs.
        const slot = (s.activeIndex + 1) % 3;
        if (!s.heroes[slot].down && s.heroes[slot].cooldowns.swap <= 0.01) {
          const heroEl = await center(`.hero-med[data-slot="${slot}"]`);
          await tap(heroEl.x, heroEl.y, 60);
          swaps++;
          await wait(80);
          const waitSwap = await waitFor(async () => {
            const n = await state();
            return n.activeIndex === slot ? n : null;
          }, 2500);
          if (!waitSwap) await wait(150);
          // The lesson counts a pair only when the player struck since the last one.
          await setAttack(true);
          await wait(350);
        } else {
          await wait(100);
        }
        continue;
      }
      // mark differs from active element: strike to react
      await setAttack(true);
      await wait(70);
    }
    await setAttack(false);
    const after = await waitFor(async () => {
      const n = await state();
      if (!n.tutorial) return n;
      return n.tutorial.step !== 'react' ? n : null;
    }, 5000);
    ok('tutorial react by tapping portrait and swapping', !!after, `swaps=${swaps}, reactions=${lastProgress}`);
    await wait(500);
    await snap('tutorial-tame');
  }

  // --- TAME: a wavering familiar, then one that has to be weakened first ---
  {
    await waitFor(async () => (await state()).tutorial?.step === 'tame', 5000);
    const tame = page.locator('[data-testid="touch-tame"]');
    const tameStart = Date.now();
    let holding = 0;
    let done = false;
    while (Date.now() - tameStart < 30000) {
      s = await state();
      if (!s.tutorial && !s.tutorialActive) {
        done = true;
        break;
      }
      const e = s.tutorial?.training;
      if (!e || s.tutorial.done) {
        await releaseStick();
        await wait(80);
        continue;
      }
      if (!e.wavering) {
        await releaseStick();
        const attack = await center('[data-testid="touch-attack"]');
        const id = await touchStart(attack.x, attack.y);
        await wait(250);
        await touchEnd(id);
        await wait(60);
        continue;
      }
      if (!(await tame.isVisible())) {
        await stickTo(e.x - s.x, e.z - s.z);
        await wait(70);
        continue;
      }
      await releaseStick();
      const { progress } = s.tutorial;
      const c = await center('[data-testid="touch-tame"]');
      const holdId = await touchStart(c.x, c.y);
      await wait(180);
      if (await tame.evaluate((el) => el.classList.contains('is-pressed'))) holding++;
      await waitFor(async () => {
        const n = await state();
        return !n.tutorial || n.tutorial.progress !== progress;
      }, 6000);
      await touchEnd(holdId);
      await wait(80);
    }
    await releaseStick();
    ok('tutorial tame by weakening and holding Hold to tame', done && holding === 2, `held=${holding}`);
    await wait(500);
  }

  // --- Walk across the bridge to the first fight ---
  {
    await wait(900);
    const start = Date.now();
    let arrived = null;
    while (Date.now() - start < 16000) {
      s = await state();
      if (s.islet >= 1 && s.enemies.length > 0) {
        arrived = s;
        break;
      }
      const dx = 0 - s.x;
      const dz = -38 - s.z;
      await stickTo(dx, dz);
      await wait(90);
    }
    await releaseStick();
    ok(
      'walked over the bridge into the first fight',
      !!arrived,
      arrived ? `islet=${arrived.islet} enemies=${arrived.enemies.length}` : 'timed out'
    );
    await wait(1100);
    await snap('fight');
  }
} catch (err) {
  errors.push(String(err?.stack ?? err).slice(0, 500));
  failed = true;
} finally {
  await releaseStick();
  for (const id of [...active.keys()]) await touchEnd(id).catch(() => {});
  await context.close().catch(() => {});
  await browser.close().catch(() => {});
  clearTimeout(timeoutId);
}
if (errors.length) failed = true;
console.log(`${stamp()} ${failed ? 'FAILED' : 'ALL OK'}${errors.length ? ` ${JSON.stringify(errors)}` : ''}`);
process.exitCode = failed ? 1 : 0;
