// Clicks through title -> run -> summary -> retry and reports errors.
// node scripts/playthrough.mjs <base-url> <prefix> [--fast]   (--fast needs the dev build's debug API)
import { createRequire } from 'node:module';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const require = createRequire(import.meta.url);
const pw = require(process.env.PLAYWRIGHT_DIR ?? 'playwright');
const [base, prefix, mode] = process.argv.slice(2);
const fast = mode === '--fast';
const cache = path.join(os.homedir(), '.cache/ms-playwright');
const dir = fs.readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort().at(-1);
const browser = await pw.chromium.launch({ executablePath: path.join(cache, dir, 'chrome-linux64/chrome'), headless: true, args: ['--use-angle=vulkan', '--enable-features=Vulkan', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const limit = fast ? 170000 : 700000;
setTimeout(() => { console.log('TIMEOUT'); process.exit(2); }, limit).unref();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('console', (m) => m.type() === 'error' && console.log('ERR', m.text().slice(0, 300)));
page.on('pageerror', (e) => console.log('PAGE', e.stack?.slice(0, 400)));
page.on('response', (r) => r.status() >= 400 && console.log(r.status(), r.url()));
let n = 0;
const snap = async (name) => { await page.screenshot({ path: `${prefix}-${n++}-${name}.jpg`, type: 'jpeg', quality: 88 }); console.log(((performance.now() - t0) / 1000).toFixed(0) + 's', name); };
const id = (t) => page.locator(`[data-testid="${t}"]`);
const t0 = performance.now();
if (fast) {
  await page.goto(`${base}/index.html`);
  await page.locator('.gate-layer').waitFor({ state: 'visible', timeout: 30000 });
  await page.waitForTimeout(800); await page.keyboard.press('KeyX');
  await id('title-play').waitFor({ state: 'visible', timeout: 30000 });
  await page.waitForTimeout(1500); await snap('title');
  await id('title-play').click(); await page.waitForTimeout(2500); await snap('start');
  await page.keyboard.press('KeyT'); await page.waitForTimeout(500);
  await page.keyboard.press('Escape'); await page.waitForTimeout(600); await snap('pause');
  await id('pause-resume').click(); await page.waitForTimeout(500);
  await page.evaluate(() => { __game.autopilot(true); __game.god(true); __game.timescale(4); });
} else {
  await page.goto(`${base}/index.html?autoplay=1&seed=${process.env.SEED ?? 1}${process.env.TEAM ? `&team=${process.env.TEAM}` : ""}`);
}
let last = '';
while (!(await id('summary-play-again').isVisible())) {
  await page.waitForTimeout(400);
  const text = await page.evaluate(() => document.querySelector('.banner-title')?.textContent ?? '');
  if (text && text !== last) { last = text; await page.waitForTimeout(500); await snap(text.replace(/\W+/g, '')); }
}
await page.waitForTimeout(2500); await snap('summary');
console.log((await page.evaluate(() => document.querySelector('.summary-play-again')?.closest('section,div[class*="screen"]')?.textContent ?? '')).replace(/\s+/g, ' ').slice(0, 400));
await page.evaluate(() => window.__game?.autopilot(false));
await id('summary-play-again').click(); await page.waitForTimeout(2500); await snap('again');
await browser.close();
