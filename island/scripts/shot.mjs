// Screenshots a page of the running dev server on the real GPU.
// node scripts/shot.mjs <url-path> <out.png> [--wait ms] [--eval "js"] [--after ms] [--size 1280x720] [--clip x,y,w,h]
// --eval runs in the page after --wait; its JSON result is printed. Console errors are printed too.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const require = createRequire(import.meta.url);
const candidates = [process.env.PLAYWRIGHT_DIR ?? 'playwright'];
let pw;
for (const c of candidates) { try { pw = require(process.env.PLAYWRIGHT_DIR ?? c); break; } catch { /* try next */ } }
if (!pw) throw new Error('Install playwright or set PLAYWRIGHT_DIR');
const [url, out, ...rest] = process.argv.slice(2);
const opt = (name, fallback) => { const i = rest.indexOf('--' + name); return i < 0 ? fallback : rest[i + 1]; };
const [width, height] = opt('size', '1280x720').split('x').map(Number);
const cache = path.join(os.homedir(), '.cache/ms-playwright');
const dir = fs.readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort().at(-1);
const executablePath = process.env.CHROME ?? path.join(cache, dir, 'chrome-linux64/chrome');
const browser = await pw.chromium.launch({ executablePath, headless: true, args: ['--use-angle=vulkan', '--enable-features=Vulkan', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const kill = setTimeout(() => { console.error('shot: timed out'); process.exit(2); }, 90000);
try {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log(`[${m.type()}]`, m.text().slice(0, 600)));
  page.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
  await page.goto(`${process.env.BASE ?? 'http://localhost:5180'}/${url.replace(/^\//, '')}`);
  await page.waitForTimeout(Number(opt('wait', 2500)));
  const js = opt('eval');
  if (js) console.log('eval:', JSON.stringify(await page.evaluate(js)));
  await page.waitForTimeout(Number(opt('after', 0)));
  const clip = opt('clip');
  const [x, y, w, h] = clip ? clip.split(',').map(Number) : [];
  await page.screenshot({ path: out, ...(clip ? { clip: { x, y, width: w, height: h } } : {}) });
} finally { clearTimeout(kill); await browser.close(); }
