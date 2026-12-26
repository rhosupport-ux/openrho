// Hover every interactive element inside a region of a page and save a before/after crop for each,
// plus the computed style changes (what the hover actually does).
// Usage: node hoverall.js <url> <outdir> <selectorForRegion>
const { chromium } = require('playwright-core');
const fs = require('fs');
const CDP_URL = process.env.CDP_URL || 'http://127.0.0.1:9333';
const [url, out, regionSel] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const PROPS = ['backgroundColor', 'color', 'borderColor', 'boxShadow', 'transform', 'opacity', 'outline', 'textDecorationLine', 'cursor'];
(async () => {
  const b = await chromium.connectOverCDP(CDP_URL);
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  await p.goto(url, { waitUntil: 'networkidle' });
  await p.waitForTimeout(3000);
  const region = await p.$(regionSel);
  if (!region) { console.log('no region'); process.exit(1); }
  await region.scrollIntoViewIfNeeded();
  const els = await region.$$('button, a, [role=button], [role=tab], [role=menuitem], [tabindex]:not([tabindex="-1"]), summary, [data-state]');
  const results = [];
  let i = 0;
  for (const el of els.slice(0, 80)) {
    const box = await el.boundingBox();
    if (!box || box.width < 4 || box.height < 4) continue;
    const label = (await el.evaluate(e => (e.innerText || e.getAttribute('aria-label') || e.getAttribute('title') || e.tagName).trim().replace(/\s+/g, ' ').slice(0, 60)));
    const before = await el.evaluate((e, P) => { const s = getComputedStyle(e); return Object.fromEntries(P.map(k => [k, s[k]])); }, PROPS);
    await p.mouse.move(5, 5); await p.waitForTimeout(150);
    await el.scrollIntoViewIfNeeded();
    const bb = await el.boundingBox();
    const pad = 24, clip = { x: Math.max(0, bb.x - pad), y: Math.max(0, bb.y - pad), width: Math.min(1440, bb.width + 2 * pad), height: bb.height + 2 * pad };
    await p.screenshot({ path: `${out}/${String(i).padStart(2, '0')}-a.png`, clip });
    await p.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2, { steps: 4 });
    await p.waitForTimeout(400);
    const after = await el.evaluate((e, P) => { const s = getComputedStyle(e); return Object.fromEntries(P.map(k => [k, s[k]])); }, PROPS);
    const tip = await p.evaluate(() => { const t = document.querySelector('[role=tooltip], [data-radix-popper-content-wrapper]'); return t ? t.innerText.slice(0, 80) : null; });
    await p.screenshot({ path: `${out}/${String(i).padStart(2, '0')}-b.png`, clip: { ...clip, height: clip.height + (tip ? 60 : 0) } });
    const changed = Object.fromEntries(PROPS.filter(k => before[k] !== after[k]).map(k => [k, [before[k], after[k]]]));
    results.push({ i, label, tag: await el.evaluate(e => e.tagName), changed, tooltip: tip, cursor: after.cursor });
    i++;
  }
  fs.writeFileSync(`${out}/hover.json`, JSON.stringify(results, null, 1));
  console.log(`hovered ${results.length}; with a visible change: ${results.filter(r => Object.keys(r.changed).length || r.tooltip).length}`);
  await ctx.close(); await b.close().catch(() => {});
})();
