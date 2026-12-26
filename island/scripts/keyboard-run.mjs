// Plays the opening of the game with keyboard input only (no page.mouse, no clicks).
// Gate -> title -> full tutorial -> bridge -> clears the first wave of arena 1.
// node scripts/keyboard-run.mjs [base-url] [screenshot-prefix]
// Screenshots go to .cache/ when a prefix is given. Reads dev debug state only to steer keys.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const pw = require(process.env.PLAYWRIGHT_DIR ?? 'playwright');
const base = (process.argv[2] ?? process.env.BASE ?? 'http://localhost:5191').replace(/\/+$/, '');
const prefix = process.argv[3] ?? '.cache/keyboard-run';
const stageQuery = ['caves', 'ember', 'frost', 'forest'].includes(process.env.STAGE)
  ? `?stage=${process.env.STAGE}`
  : '';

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
  ],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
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

const errors = [];
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 400)}`);
});
page.on('pageerror', (e) => errors.push(`pageerror: ${(e.stack ?? e.message).slice(0, 600)}`));
page.on('response', (r) => {
  if (r.status() >= 400) errors.push(`http ${r.status()}: ${r.url()}`);
});

const t0 = performance.now();
const elapsed = () => ((performance.now() - t0) / 1000).toFixed(1);
const log = (...a) => console.log(`[${elapsed()}s]`, ...a);
const sleep = (ms) => page.waitForTimeout(ms);
const state = () => page.evaluate(() => window.__game?.state?.() ?? null);
let shots = 0;
const snap = async (name) => {
  if (prefix === '') return;
  fs.mkdirSync(path.dirname(prefix), { recursive: true });
  await page.screenshot({
    path: `${prefix}-${String(shots++).padStart(2, '0')}-${name}.jpg`,
    type: 'jpeg',
    quality: 85,
  });
};

let held = new Set();
const KEYCODE = {
  w: 'KeyW',
  a: 'KeyA',
  s: 'KeyS',
  d: 'KeyD',
  j: 'KeyJ',
  k: 'KeyK',
  l: 'KeyL',
  f: 'KeyF',
  space: 'Space',
  enter: 'Enter',
  escape: 'Escape',
};
async function setKeys(want) {
  const next = new Set(want);
  for (const k of [...held]) {
    if (!next.has(k)) {
      await page.keyboard.up(KEYCODE[k] ?? k);
      held.delete(k);
    }
  }
  for (const k of next) {
    if (!held.has(k)) {
      await page.keyboard.down(KEYCODE[k] ?? k);
      held.add(k);
    }
  }
}
const releaseAll = () => setKeys([]);
async function tap(k) {
  await page.keyboard.press(KEYCODE[k] ?? k);
}

// World-axis keyboard steering toward a point (W = -z, S = +z, A = -x, D = +x).
function dirKeys(dx, dz, dead = 0.2) {
  const keys = [];
  if (dx > dead) keys.push('d');
  else if (dx < -dead) keys.push('a');
  if (dz > dead) keys.push('s');
  else if (dz < -dead) keys.push('w');
  return keys;
}
function dist2d(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

async function waitUntil(fn, timeoutMs, label) {
  const end = performance.now() + timeoutMs;
  for (;;) {
    const s = await state();
    if (fn(s)) return s;
    if (performance.now() > end) {
      const summary = s
        ? {
            mode: s.mode,
            islet: s.islet,
            director: s.director,
            wave: s.wave,
            tutorialActive: s.tutorialActive,
            tutorial: s.tutorial,
            enemies: s.enemies?.length,
            bridgeOpen: s.bridgeOpen,
          }
        : s;
      throw new Error(`timeout waiting for ${label}: ${JSON.stringify(summary).slice(0, 500)}`);
    }
    await sleep(80);
  }
}

try {
  // 1. Gate
  await page.goto(`${base}/index.html${stageQuery}`);
  await page.locator('[data-testid="gate-screen"]').waitFor({ state: 'visible', timeout: 45000 });
  await sleep(350);
  await snap('gate');
  log('gate visible; pressing Enter');
  await page.keyboard.press('Enter');
  await page.locator('[data-testid="title-play"]').waitFor({ state: 'visible', timeout: 30000 });
  await sleep(900);
  await snap('title');
  log('title visible; pressing Enter to play');
  await page.keyboard.press('Enter');
  await waitUntil((s) => s && s.mode === 'playing' && s.tutorialActive && s.tutorial, 15000, 'tutorial start');
  await page.evaluate(() => {
    const el = document.activeElement;
    if (el && el.blur) el.blur();
  });
  log('tutorial started');

  // 2. Tutorial
  const tutStart = performance.now();
  let lastStep = -1;
  let lastProgress = -1;
  let lastDone = false;
  let pressAt = 0;
  let swapUsed = new Set();
  let reactStep = -1;
  let dodgeTapAt = 0;
  while (performance.now() - tutStart < 130000) {
    const s = await state();
    if (!s || !s.tutorialActive || !s.tutorial) break;
    const t = s.tutorial;
    const h = s.heroes[s.activeIndex];
    if (t.stepIndex !== lastStep || t.progress !== lastProgress || t.done !== lastDone) {
      log(`tutorial ${t.step} step=${t.stepIndex} progress=${t.progress}/${t.goal} done=${t.done} activeHero=${h?.id}`);
      if (t.stepIndex !== lastStep) {
        lastStep = t.stepIndex;
        await snap(`tutorial-${t.step}`);
      }
      if (t.done && !lastDone) await snap(`tutorial-${t.step}-done`);
      lastProgress = t.progress;
      lastDone = t.done;
    }
    if (t.stepIndex !== reactStep) {
      reactStep = t.stepIndex;
      swapUsed = new Set();
    }

    if (t.done) {
      await releaseAll();
      await sleep(90);
      continue;
    }

    if (t.step === 'move') {
      const left = t.markers.filter((m) => !m.reached);
      if (left.length === 0) {
        await releaseAll();
        await sleep(60);
        continue;
      }
      left.sort((a, b) => dist2d(a, h) - dist2d(b, h));
      const m = left[0];
      const dx = m.x - h.x,
        dz = m.z - h.z;
      if (Math.hypot(dx, dz) < 0.35) {
        await releaseAll();
        await sleep(40);
      } else await setKeys(dirKeys(dx, dz, 0.15));
      await sleep(45);
    } else if (t.step === 'attack') {
      const e = t.training;
      if (!e) {
        await releaseAll();
        await sleep(80);
        continue;
      }
      const dx = e.x - h.x,
        dz = e.z - h.z;
      const d = Math.hypot(dx, dz);
      const keys = d > 1.55 ? dirKeys(dx, dz, 0.2) : [];
      keys.push('j');
      await setKeys(keys);
      await sleep(45);
    } else if (t.step === 'abilities') {
      const e = t.training;
      if (!e) {
        await releaseAll();
        await sleep(80);
        continue;
      }
      const dx = e.x - h.x,
        dz = e.z - h.z;
      if (Math.hypot(dx, dz) > 2.6) {
        await setKeys(dirKeys(dx, dz, 0.2));
        await sleep(50);
        continue;
      }
      await releaseAll();
      const now = performance.now();
      if (t.progress === 0 && h.cooldowns.q <= 0.01 && now - pressAt > 450) {
        await tap('k');
        pressAt = now;
        await sleep(120);
      } else if (t.progress === 1 && h.cooldowns.e <= 0.01 && now - pressAt > 450) {
        await tap('l');
        pressAt = now;
        await sleep(120);
      } else {
        await sleep(80);
      }
    } else if (t.step === 'swap') {
      await releaseAll();
      await tap('i');
      await sleep(400);
    } else if (t.step === 'dodge') {
      await releaseAll();
      const now = performance.now();
      const inWindow =
        (t.spanPhase === 'telegraph' && t.spanT >= t.spanDur - 0.42) || (t.spanPhase === 'pause' && t.spanT <= 0.16);
      if (inWindow && h.dodgeCharges > 0 && now - dodgeTapAt > 550) {
        await tap('space');
        dodgeTapAt = now;
        log(`dodge: pressing Space phase=${t.spanPhase} t=${t.spanT.toFixed(2)}/${t.spanDur}`);
      }
      await sleep(35);
    } else if (t.step === 'react') {
      const e = t.training;
      if (!e) {
        await releaseAll();
        await sleep(80);
        continue;
      }
      const dx = e.x - h.x,
        dz = e.z - h.z;
      const d = Math.hypot(dx, dz);
      const freshMark = !!e.mark && e.markT > 0.15;
      const marked = freshMark && e.mark === h.element;
      const candidates = [0, 1, 2].filter(
        (i) => i !== s.activeIndex && !swapUsed.has(i) && s.heroes[i].cooldowns.swap <= 0.05
      );
      const swapIdx = candidates.find((i) => s.heroes[i].element !== e.mark) ?? candidates[0];
      if (marked && d <= 2.55 && swapIdx !== undefined) {
        await releaseAll();
        swapUsed.add(swapIdx);
        log(`react: swapping to hero ${swapIdx} (${s.heroes[swapIdx].element}) on ${e.mark} mark, d=${d.toFixed(2)}`);
        await page.keyboard.press(`Digit${swapIdx + 1}`);
        await sleep(250);
      } else if (marked && swapIdx !== undefined) {
        await setKeys(dirKeys(dx, dz, 0.15));
        await sleep(45);
      } else if (freshMark && e.mark !== h.element) {
        // mark belongs to another element than the active hero: mark with the active element again
        const keys = d > 1.55 ? dirKeys(dx, dz, 0.2) : [];
        keys.push('j');
        await setKeys(keys);
        await sleep(45);
      } else {
        const keys = d > 1.55 ? dirKeys(dx, dz, 0.2) : [];
        keys.push('j');
        await setKeys(keys);
        await sleep(45);
      }
    } else if (t.step === 'tame') {
      const e = t.training;
      if (!e) {
        await releaseAll();
        await sleep(80);
        continue;
      }
      const dx = e.x - h.x,
        dz = e.z - h.z;
      const d = Math.hypot(dx, dz);
      const keys = d > 2.0 ? dirKeys(dx, dz, 0.2) : [];
      keys.push('f');
      await setKeys(keys);
      await sleep(45);
    }
  }
  await releaseAll();
  const tutEnd = await state();
  if (!tutEnd || tutEnd.tutorialActive || tutEnd.tutorial) throw new Error('tutorial did not finish in time');
  const banner = await page.evaluate(() => document.querySelector('.banner-title')?.textContent?.toLowerCase() ?? '');
  if (!banner.includes('ready!')) throw new Error(`tutorial end banner was ${JSON.stringify(banner)}, expected Ready!`);
  await sleep(450);
  await snap('ready');
  const afterTut = await waitUntil(
    (s) => s && !s.tutorialActive && !s.tutorial && s.bridgeOpen?.[0] === true,
    12000,
    'bridge 0 opening after tutorial'
  );
  if (!afterTut.bridgeOpen?.[0])
    throw new Error(`bridge 0 did not open after tutorial: ${JSON.stringify(afterTut.bridgeOpen)}`);
  log(
    `tutorial complete, banner="${banner}", bridgeOpen=${JSON.stringify(afterTut.bridgeOpen)}, tutorialDone=${afterTut.tutorialDone}`
  );

  // 3. Cross the bridge to arena 1 (islet center 0,-38; bridge 0 is along x=0)
  let arrived = null;
  const travelStart = performance.now();
  while (performance.now() - travelStart < 60000) {
    const s = await state();
    const h = s.heroes[s.activeIndex];
    if (s.islet === 1 && s.director === 'combat' && s.enemies.length > 0) {
      arrived = s;
      break;
    }
    if (s.islet === 1 && s.director === 'combat') {
      arrived = s;
      break;
    }
    const wp = h.z > -11.5 ? { x: 0, z: -12.5 } : { x: 0, z: -38 };
    await setKeys(dirKeys(wp.x - h.x, wp.z - h.z, 0.15));
    await sleep(45);
  }
  if (!arrived) throw new Error('never reached arena 1');
  await releaseAll();
  log(
    `arena 1 started: islet=${arrived.islet} director=${arrived.director} wave=${arrived.wave}/${arrived.waveTotal} enemies=${arrived.enemies.length}`
  );
  await sleep(400);
  await snap('arena1-wave0');

  // 4. Clear the first wave
  const fightStart = performance.now();
  let cleared = false;
  while (performance.now() - fightStart < 90000) {
    const s = await state();
    if (!s) break;
    if (s.islet === 1 && (s.wave >= 1 || s.director === 'cleared')) {
      cleared = true;
      break;
    }
    if (s.mode !== 'playing') {
      await releaseAll();
      await sleep(80);
      continue;
    }
    const h = s.heroes[s.activeIndex];
    const alive = s.enemies.filter((e) => e.state !== 'dead' && e.state !== 'purified');
    if (alive.length === 0) {
      await releaseAll();
      await sleep(60);
      continue;
    }
    alive.sort((a, b) => dist2d(a, h) - dist2d(b, h));
    const e = alive[0];
    const dx = e.x - h.x,
      dz = e.z - h.z;
    const d = Math.hypot(dx, dz);
    const keys = d > 1.7 ? dirKeys(dx, dz, 0.2) : [];
    keys.push('j');
    await setKeys(keys);
    const now = performance.now();
    if (now - pressAt > 700) {
      if (h.cooldowns.q <= 0.01) {
        await tap('k');
        pressAt = now;
      } else if (h.cooldowns.e <= 0.01) {
        await tap('l');
        pressAt = now;
      }
    }
    await sleep(45);
  }
  await releaseAll();
  if (!cleared) {
    const s = await state();
    throw new Error(
      `first wave not cleared: wave=${s?.wave} enemies=${s?.enemies?.length} heroHp=${s?.heroes?.map((x) => x.hp)}`
    );
  }
  const finalState = await state();
  await sleep(300);
  await snap('arena1-wave1');
  log(
    `first wave cleared! wave=${finalState.wave}/${finalState.waveTotal} defeated=${finalState.stats?.defeated} tamed=${finalState.stats?.tamed?.length} islet=${finalState.islet}`
  );
  console.log(
    JSON.stringify(
      {
        ok: errors.length === 0,
        tutorialDone: finalState.tutorialDone,
        bridgeOpen: finalState.bridgeOpen,
        aimMode: finalState.aimMode,
        islet: finalState.islet,
        director: finalState.director,
        wave: finalState.wave,
        waveTotal: finalState.waveTotal,
        heroHp: finalState.heroes.map((h) => `${h.id}:${h.hp}/${h.maxHp}`),
        defeated: finalState.stats?.defeated,
        reactions: finalState.stats?.reactions,
        errors,
      },
      null,
      2
    )
  );
  if (errors.length > 0) process.exitCode = 1;
} catch (err) {
  console.error('KEYBOARD RUN FAILED:', err?.message ?? err);
  await releaseAll().catch(() => {});
  if (errors.length) console.error('Errors:', errors.join('\n'));
  process.exitCode = 1;
} finally {
  await browser.close();
}
