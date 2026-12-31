// 指定した時刻の画面を撮る開発用の道具
// 使い方: node scripts/shot.mjs <出力先> <秒,秒,...> [--size 960x540] [--query "quality=high"] [--webgpu] [--url http://...]
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const [out, times, ...rest] = process.argv.slice(2);
const opt = (k, d) => { const i = rest.indexOf(k); return i < 0 ? d : rest[i + 1]; };
const [w, h] = opt('--size', '960x540').split('x').map(Number);
const gpu = rest.includes('--webgpu');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  args: gpu
    ? ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--enable-features=Vulkan']
    : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
let bad = 0;
page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GPU stall|swiftshader/i.test(m.text())) { bad++; if (bad < 12) console.log(m.type(), m.text().slice(0, 700)); } });
page.on('pageerror', (e) => console.log('pageerror', e.message, e.stack?.slice(0, 600)));
await page.goto(`${opt('--url', 'http://127.0.0.1:5173/')}?shot=1&${opt('--query', '')}${gpu ? '' : '&renderer=webgl'}`);
await page.waitForFunction(() => window.__app, null, { timeout: 60000 });
console.log('backend', await page.evaluate(() => window.__app.engine.backend));
for (const t of times.split(',').map(Number)) {
  const s = Date.now();
  try {
    await page.evaluate((x) => Promise.race([window.__app.renderAt(x), new Promise((_, r) => setTimeout(() => r(new Error('timeout')), 60000))]), t);
    const path = `${out}/${String(t).padStart(3, '0')}.png`;
    if (rest.includes('--ui')) await page.screenshot({ path, timeout: 60000 });
    else writeFileSync(path, Buffer.from((await page.evaluate(() => window.__app.capture())).split(',')[1], 'base64'));
    console.log(t, `${Date.now() - s}ms`);
  } catch (e) { console.log(t, 'FAILED', e.message.slice(0, 300)); }
}
await browser.close();
