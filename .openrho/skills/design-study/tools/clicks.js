// Click matching text elements anywhere on a page and save before/after crops plus popup contents.
// Usage: node clicks.js <url> <outdir> <targetText1> [targetText2...]
const { chromium } = require('playwright-core');
const fs = require('fs');
const CDP_URL = process.env.CDP_URL || 'http://127.0.0.1:9333';
const [url, out, ...targets] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
(async () => {
  const b = await chromium.connectOverCDP(CDP_URL);
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  await p.goto(url, { waitUntil: 'networkidle' }); await p.waitForTimeout(2500);
  let i = 0;
  for (const t of targets) {
    const loc = p.getByText(t, { exact: false }).first();
    try {
      await loc.scrollIntoViewIfNeeded(); await p.waitForTimeout(300);
      const bb = await loc.boundingBox();
      await p.screenshot({ path: `${out}/${i}-before.png`, clip: { x: 0, y: Math.max(0, bb.y - 250), width: 1440, height: 600 } });
      await loc.click(); await p.waitForTimeout(900);
      const bb2 = await loc.boundingBox().catch(() => bb) || bb;
      await p.screenshot({ path: `${out}/${i}-after.png`, clip: { x: 0, y: Math.max(0, bb2.y - 250), width: 1440, height: 600 } });
      const pop = await p.evaluate(() => [...document.querySelectorAll('[role=menu],[role=listbox],[role=dialog],[data-radix-popper-content-wrapper]')].map(e => e.innerText.slice(0, 300)));
      console.log(i, t, '=> popups:', JSON.stringify(pop).slice(0, 400));
      await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    } catch (e) { console.log(i, t, 'ERR', e.message.slice(0, 120)); }
    i++;
  }
  await ctx.close(); await b.close().catch(() => {});
})();
