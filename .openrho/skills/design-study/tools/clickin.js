// Click matching controls inside a region and capture resulting menus, popups, or expanded rows.
// Usage: node clickin.js <url> <outdir> <regionSelector> <text1> [text2...]
const { chromium } = require('playwright-core');
const CDP_URL = process.env.CDP_URL || 'http://127.0.0.1:9333';
const [url, out, regionSel, ...texts] = process.argv.slice(2);
require('fs').mkdirSync(out, { recursive: true });
(async () => {
  const b = await chromium.connectOverCDP(CDP_URL);
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  await p.goto(url, { waitUntil: 'networkidle' }); await p.waitForTimeout(2500);
  const region = await p.$(regionSel); await region.scrollIntoViewIfNeeded();
  await region.screenshot({ path: `${out}/region-0.png` });
  let i = 1;
  for (const t of texts) {
    const h = await p.evaluateHandle(([sel, t]) => { const r = document.querySelector(sel); const c = [...r.querySelectorAll('button,[role=button],div,span')].filter(e => (e.innerText || '').trim().startsWith(t)); c.sort((a, b) => a.innerText.length - b.innerText.length); return c[0] || null; }, [regionSel, t]);
    const el = h.asElement();
    if (!el) { console.log(t, 'not found'); continue; }
    await el.scrollIntoViewIfNeeded().catch(() => {});
    const bb = await el.boundingBox();
    if (bb) await p.mouse.click(bb.x + Math.min(bb.width / 2, 60), bb.y + bb.height / 2); else await el.evaluate(e => e.click());
    await p.waitForTimeout(1000);
    await region.screenshot({ path: `${out}/region-${i}.png` });
    const pop = await p.evaluate(() => [...document.querySelectorAll('[role=menu],[role=listbox],[role=dialog],[data-radix-popper-content-wrapper]')].map(e => e.innerText.replace(/\n+/g, ' | ').slice(0, 300)));
    console.log(i, t, 'popups:', JSON.stringify(pop));
    if (pop.length) { await p.screenshot({ path: `${out}/page-${i}.png` }); await p.keyboard.press('Escape'); await p.waitForTimeout(300); }
    i++;
  }
  await ctx.close(); await b.close().catch(() => {});
})();
