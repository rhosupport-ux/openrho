// ui-states harness: load a page under each failure condition and screenshot what the person sees.
// Usage: node states_harness.mjs <url> --api "<glob of the screen's API calls>" [--out dir] [--wait ms] [--width 390]
//        [--browser <path to chrome.exe>]  (use an installed Chromium instead of Playwright's own download)
//   e.g. node states_harness.mjs https://example.com/library --api "**/v1/assets**" --out ./states
// Needs Playwright (found like background-design/qa.mjs: PLAYWRIGHT_MODULE, or an installed playwright). Never point it at production writes: it only
// intercepts the API pattern you give and answers it itself (nothing is sent for 401/403/500/empty).
import { loadChromium } from '../background-design/qa.mjs';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const url = args.find((a, i) => !a.startsWith('--') && !(args[i - 1] || '').startsWith('--'));
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const api = opt('api', '**/api/**');
const out = opt('out', './states');
const wait = Number(opt('wait', '2500'));
const width = Number(opt('width', '390'));
if (!url) { console.error('usage: node states_harness.mjs <url> --api "<glob>" [--out dir]'); process.exit(2); }
fs.mkdirSync(out, { recursive: true });

// Each condition: how to set it up. `route` answers API calls; `before`/`after` change the network.
const json = (status, body) => (route) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
const conditions = [
  { name: 'normal' },
  { name: 'slow', cdp: { offline: false, latency: 2000, downloadThroughput: 50 * 1024, uploadThroughput: 20 * 1024 }, waitExtra: 3000 },
  { name: 'offline', afterLoad: async (page, ctx) => { await ctx.setOffline(true); await page.evaluate(() => window.dispatchEvent(new Event('offline'))); await triggerRefetch(page); } },
  { name: 'empty', route: json(200, []) },
  { name: 'error-500', route: json(500, { error: { code: 'internal', message: 'Internal error' } }) },
  { name: 'session-401', route: json(401, { error: { code: 'unauthenticated', message: 'Session expired' } }) },
  { name: 'denied-403', route: json(403, { error: { code: 'forbidden', message: 'Not allowed' } }) },
];

// After going offline, ask the page to fetch again the way a person would (a refresh control, a search, focus).
async function triggerRefetch(page) {
  const btn = page.getByRole('button', { name: /refresh|reload|retry|search|load/i }).first();
  if (await btn.count()) { await btn.click({ timeout: 1000 }).catch(() => {}); return; }
  await page.evaluate(() => { window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')); });
}

async function snapshot(page) {
  return page.evaluate(() => {
    const text = (document.body.innerText || '').trim();
    const live = [...document.querySelectorAll('[role=status],[role=alert],[aria-live]')].map(n => n.textContent.trim()).filter(Boolean);
    const visible = [...document.querySelectorAll('body *')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 4 && r.height > 4 && getComputedStyle(e).visibility !== 'hidden'; }).length;
    return { text, live, visible };
  });
}

const exe = opt('browser');
const chromium = await loadChromium();
const browser = await chromium.launch(exe ? { executablePath: exe } : (process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}));
const results = [];
let baseline = null;
for (const c of conditions) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  if (c.route) await page.route(api, c.route);
  if (c.cdp) { const s = await ctx.newCDPSession(page); await s.send('Network.enable'); await s.send('Network.emulateNetworkConditions', c.cdp); }
  let loadError = null;
  try { await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }); } catch (e) { loadError = e.message.split('\n')[0]; }
  if (c.afterLoad) { await page.waitForTimeout(wait); await c.afterLoad(page, ctx); }
  // Sample early (what shows while waiting) and late (where it settles).
  await page.waitForTimeout(600);
  const early = await snapshot(page);
  await page.screenshot({ path: path.join(out, `${c.name}-early.png`) });
  await page.waitForTimeout(wait + (c.waitExtra || 0));
  const late = await snapshot(page);
  await page.screenshot({ path: path.join(out, `${c.name}.png`), fullPage: false });
  if (c.name === 'normal') baseline = late;
  const flags = [];
  if (late.text.length < 15 || late.visible < 3) flags.push('BLANK screen');
  if (c.name === 'slow') {
    // A slow load that finishes should end like normal; judge what it showed while waiting.
    if (early.text.length < 15 || early.visible < 3) flags.push('blank while waiting (no skeleton or loader)');
    else if (baseline && early.text === baseline.text) flags.push('not slowed: the API pattern may not match (check --api)');
  } else if (c.name !== 'normal') {
    if (baseline && late.text === baseline.text) flags.push('UNCHANGED from normal (failure ignored or not triggered: check --api)');
    if (late.live.length === 0) flags.push('no live-region announcement');
  }
  if (loadError) flags.push('page load: ' + loadError);
  results.push({ condition: c.name, flags: flags.join('; ') || 'ok', says: late.text.replace(/\s+/g, ' ').slice(0, 90), live: late.live.join(' | ').slice(0, 60) });
  await ctx.close();
}
await browser.close();
console.table(results);
fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(results, null, 2));
const bad = results.filter(r => r.flags !== 'ok').length;
console.log(`${results.length} conditions, ${bad} flagged. Screenshots and report.json in ${out}`);
process.exit(bad ? 1 : 0);
