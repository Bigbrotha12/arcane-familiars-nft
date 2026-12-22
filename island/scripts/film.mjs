// Plays the game with the bot and saves a contact sheet of frames plus stats.
// node scripts/film.mjs <url-path> <prefix> [--from s] [--every s] [--count n] [--size WxH] [--eval js-per-frame]
import { createRequire } from 'node:module';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const require = createRequire(import.meta.url);
const pw = require(process.env.PLAYWRIGHT_DIR ?? 'playwright');
const [url, prefix, ...rest] = process.argv.slice(2);
const opt = (n, f) => { const i = rest.indexOf('--' + n); return i < 0 ? f : rest[i + 1]; };
const [width, height] = opt('size', '1280x720').split('x').map(Number);
const cache = path.join(os.homedir(), '.cache/ms-playwright');
const dir = fs.readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort().at(-1);
const browser = await pw.chromium.launch({ executablePath: path.join(cache, dir, 'chrome-linux64/chrome'), headless: true, args: ['--use-angle=vulkan', '--enable-features=Vulkan', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
setTimeout(() => process.exit(2), 110000).unref();
const page = await browser.newPage({ viewport: { width, height } });
const errs = new Map();
const note = (t) => errs.set(t, (errs.get(t) ?? 0) + 1);
page.on('console', (m) => m.type() === 'error' && note(m.text().slice(0, 300)));
page.on('pageerror', (e) => note('PAGE ' + e.stack?.slice(0, 400)));
page.on('response', (r) => r.status() >= 400 && note(`${r.status()} ${r.url()}`));
await page.addInitScript(() => { const f = []; let l = performance.now(); const t = (n) => { f.push(n - l); l = n; requestAnimationFrame(t); }; requestAnimationFrame(t); window.__frames = f; });
await page.goto(`${process.env.BASE ?? 'http://localhost:5180'}/${url}`);
await page.waitForTimeout(Number(opt('from', 6)) * 1000);
await page.evaluate(() => { window.__frames.length = 0; });
for (let i = 0; i < Number(opt('count', 8)); i++) {
  await page.screenshot({ path: `${prefix}-${String(i).padStart(2, '0')}.jpg`, type: 'jpeg', quality: 88 });
  const js = opt('eval', "(()=>{const s=window.__game?.state?.();return s&&{t:s.time,islet:s.islet,dir:s.director,wave:s.wave,n:s.enemies?.length,boss:s.boss&&[s.boss.hp,s.boss.phase,s.boss.state,s.boss.x,s.boss.z],h:s.heroes?.map(h=>Math.round(h.hp))}})()");
  console.log(i, JSON.stringify(await page.evaluate(js)));
  await page.waitForTimeout(Number(opt('every', 3)) * 1000);
}
console.log('frames', JSON.stringify(await page.evaluate(() => { const f = [...window.__frames].sort((a, b) => a - b); return { n: f.length, p50: f[f.length >> 1], p95: f[Math.floor(f.length * .95)], max: f.at(-1) }; })));
for (const [k, v] of errs) console.log('ERR x' + v, k);
await browser.close();
