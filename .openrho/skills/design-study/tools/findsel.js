// Print the ancestor DOM chain of a leaf element matching exact visible text, to pick a region selector.
// Usage: node findsel.js <url> "<visible text>"
const { chromium } = require('playwright-core');
const CDP_URL = process.env.CDP_URL || 'http://127.0.0.1:9333';
(async () => {
  const b = await chromium.connectOverCDP(CDP_URL);
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  await p.goto(process.argv[2], { waitUntil: 'networkidle' }); await p.waitForTimeout(2500);
  const r = await p.evaluate((txt) => {
    const w = [...document.querySelectorAll('*')].filter(e => e.children.length === 0 && e.textContent.trim() === txt)[0];
    const out = []; let e = w; for (let i = 0; e && i < 14; i++, e = e.parentElement) { const r = e.getBoundingClientRect(); out.push({ tag: e.tagName, id: e.id, cls: (e.className + '').slice(0, 100), w: Math.round(r.width), h: Math.round(r.height), data: Object.keys(e.dataset).join(',') }); }
    return out;
  }, process.argv[3]);
  console.log(JSON.stringify(r, null, 0).replace(/},{/g, '},\n{'));
  await ctx.close(); await b.close().catch(() => {});
})();
