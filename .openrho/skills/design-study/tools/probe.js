// Probe an already-open tab: resource list, canvas context types, then hover frames across a region.
// Usage: node probe.js <url-substring> <outdir> [x0,y0,x1,y1] [steps]
const { chromium } = require('playwright-core');
const fs = require('fs');
const CDP_URL = process.env.CDP_URL || 'http://127.0.0.1:9333';
const [match, out, box = '200,150,1240,700', steps = '8'] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
(async () => {
  const browser = await chromium.connectOverCDP(CDP_URL);
  const page = browser.contexts().flatMap(c => c.pages()).find(p => p.url().includes(match));
  if (!page) { console.log('no tab'); process.exit(1); }
  await page.bringToFront();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.reload({ waitUntil: 'networkidle' }).catch(() => {});
  await page.waitForTimeout(5000);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(2000);
  const info = await page.evaluate(() => ({
    resources: performance.getEntriesByType('resource').map(r => r.name).filter(n => /\.(js|mp4|webm|glsl|wasm|json|woff2?)(\?|$)/.test(n)),
    canvases: [...document.querySelectorAll('canvas')].map(c => ({ w: c.width, h: c.height, cls: c.className, ctx: c.getContext('2d') ? '2d-available' : 'webgl-or-taken' })),
    videos: [...document.querySelectorAll('video')].map(v => ({ src: v.currentSrc, paused: v.paused, t: v.currentTime, muted: v.muted, playsInline: v.playsInline, rs: v.readyState, style: v.getAttribute('style'), cls: v.className })),
  }));
  fs.writeFileSync(`${out}/probe.json`, JSON.stringify(info, null, 1));
  console.log(JSON.stringify({ res: info.resources.length, canvases: info.canvases, videos: info.videos }, null, 0).slice(0, 1500));
  const [x0, y0, x1, y1] = box.split(',').map(Number);
  for (let i = 0; i < +steps; i++) {
    const x = x0 + (x1 - x0) * i / (+steps - 1), y = y0 + (y1 - y0) * i / (+steps - 1);
    await page.mouse.move(x, y, { steps: 10 });
    await page.waitForTimeout(350);
    await page.screenshot({ path: `${out}/hover-${String(i).padStart(2, '0')}.png` });
  }
  await browser.close().catch(() => {});
})();
