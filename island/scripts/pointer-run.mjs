// Picks boons and leaves the summary with a real mouse click or a real finger, never the keyboard.
// PLAYWRIGHT_DIR=... node scripts/pointer-run.mjs <dev-server-url> <screenshot-prefix>
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT_DIR ?? 'playwright');
const [base, prefix] = process.argv.slice(2);
const stageName = ['caves', 'ember', 'frost', 'forest', 'archive'].includes(process.env.STAGE) ? process.env.STAGE : '';
const multiStage = stageName !== '';
const stageQuery = stageName ? `&stage=${stageName}` : '';
const cache = path.join(os.homedir(), '.cache/ms-playwright');
const dir = fs
  .readdirSync(cache)
  .filter((d) => /^chromium-\d+$/.test(d))
  .sort()
  .at(-1);
const browser = await pw.chromium.launch({
  executablePath: path.join(cache, dir, 'chrome-linux64/chrome'),
  headless: true,
  args: ['--use-angle=vulkan', '--enable-features=Vulkan', '--ignore-gpu-blocklist'],
});
setTimeout(() => {
  console.log('TIMEOUT');
  process.exit(2);
}, 85000).unref();
let failed = false;

async function run(kind) {
  const touch = kind === 'touch';
  const context = await browser.newContext(
    touch
      ? { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true }
      : { viewport: { width: 1280, height: 720 } }
  );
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
  const ok = (name, pass, info = '') => {
    console.log(`${kind} ${pass ? 'PASS' : 'FAIL'} ${name} ${info}`);
    if (!pass) failed = true;
  };
  page.on('pageerror', (e) => ok('page error', false, e.message));
  const press = async (testid) => {
    const box = await page.locator(`[data-testid="${testid}"]`).boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    if (touch) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
  };
  const boons = () => page.evaluate(() => window.__game.state().boons ?? []);
  await page.goto(`${base}/index.html?skip=1&seed=5${stageQuery}`);
  await page.waitForFunction(() => window.__game?.state?.()?.mode === 'playing', null, { timeout: 30000 });
  await page.evaluate(() => {
    window.__game.god(true);
    window.__game.timescale(4);
    window.__game.autopilot(true);
  });
  for (let n = 1; n <= 3; n++) {
    // The autopilot fights; it is off again before the cards open, so the pick is ours.
    await page.waitForFunction(
      (k) => {
        const s = window.__game.state();
        if (s.islet === k && (s.director === 'cleared' || s.mode === 'transition')) window.__game.autopilot(false);
        else if (s.director === 'combat') window.__game.killAll();
        const el = document.querySelector('[data-testid="boon-screen"]');
        return el && !el.hidden && s.islet === k;
      },
      n,
      { timeout: 30000, polling: 50 }
    );
    await page.waitForTimeout(900);
    const want = await page.locator(`[data-testid="boon-card-${n - 1}"]`).getAttribute('data-boon-id');
    await page.screenshot({ path: `${prefix}-${kind}-boon${n}.png` });
    await press(`boon-card-${n - 1}`);
    await page.waitForTimeout(600);
    const have = await boons();
    ok(
      `boon ${n} picked`,
      have.includes(want) && (multiStage ? have.length >= n : have.length === n),
      `${want} -> [${have}]`
    );
    if (!have.includes(want)) return;
    await page.evaluate(() => window.__game.autopilot(true));
  }
  await press('touch-pause');
  await page.locator('[data-testid="pause-boons"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.waitForTimeout(350);
  const pauseBoonIds = await page.evaluate(() =>
    Array.from(document.querySelectorAll('.pause-boon')).map((el) => el.getAttribute('data-boon-id'))
  );
  const owned = await boons();
  ok(
    multiStage ? 'pause lists every owned boon' : 'pause lists all three owned boons',
    pauseBoonIds.length === owned.length && owned.every((id) => pauseBoonIds.includes(id)),
    `[${pauseBoonIds}]`
  );
  await page.screenshot({ path: `${prefix}-${kind}-pause-boons.png` });
  await press('pause-resume');
  await page.waitForTimeout(400);
  await page.waitForFunction(
    () => {
      if (window.__game.state().director === 'boss') window.__game.killAll();
      return document.querySelector('[data-testid="summary-play-again"]')?.offsetParent;
    },
    null,
    { timeout: 40000, polling: 400 }
  );
  await page.waitForTimeout(1500);
  await page.evaluate(() => window.__game.autopilot(false));
  await press('summary-play-again');
  await page.waitForTimeout(1500);
  ok('summary left', !(await page.locator('[data-testid="summary-play-again"]').isVisible()));
  await context.close();
}
await Promise.all([run('mouse'), run('touch')]);
await browser.close();
console.log(failed ? 'FAILED' : 'ALL OK');
process.exit(failed ? 1 : 0);
