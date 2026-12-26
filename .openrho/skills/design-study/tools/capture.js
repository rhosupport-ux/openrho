// Capture a public page for design study: viewport shots down the page, a full-page shot,
// design facts (fonts, colours, radii, canvas/WebGL, animations), and the interactive elements list.
// Usage: node capture.js <url> <outdir> [width] [height]
const { chromium } = require('playwright-core');
const fs = require('fs');
const CDP_URL = process.env.CDP_URL || 'http://127.0.0.1:9333';
const [url, out, w = '1440', h = '900'] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
(async () => {
  const browser = await chromium.connectOverCDP(CDP_URL);
  const ua = process.env.UA;
  const ctx = await browser.newContext({ ...(ua && { userAgent: ua }), viewport: { width: +w, height: +h } });   // a fresh context: a tab in Chrome's own first profile can hang
  const page = await ctx.newPage();
  await page.setViewportSize({ width: +w, height: +h });
  await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 }).catch(e => console.log('goto:', e.message));
  await page.waitForTimeout(4000);
  const total = await page.evaluate(() => document.documentElement.scrollHeight);
  let i = 0;
  for (let y = 0; y < total && i < 30; y += +h * 0.9, i++) {
    await page.evaluate(y => window.scrollTo(0, y), y);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${out}/scroll-${String(i).padStart(2, '0')}.png` });
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(1000);
  await page.screenshot({ path: `${out}/full.png`, fullPage: true }).catch(e => console.log('full:', e.message));
  const facts = await page.evaluate(() => {
    const cnt = (arr) => { const m = {}; arr.forEach(v => { if (v) m[v] = (m[v] || 0) + 1; }); return Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 25); };
    const els = [...document.querySelectorAll('body *')].slice(0, 6000);
    const cs = els.map(e => getComputedStyle(e));
    const heads = [...document.querySelectorAll('h1,h2,h3')].slice(0, 30).map(e => {
      const s = getComputedStyle(e); return { tag: e.tagName, text: e.innerText.slice(0, 90), font: s.fontFamily, size: s.fontSize, weight: s.fontWeight, lh: s.lineHeight, ls: s.letterSpacing, color: s.color };
    });
    const canvases = [...document.querySelectorAll('canvas')].map(c => {
      const r = c.getBoundingClientRect(); return { w: r.width, h: r.height, top: r.top + scrollY, cls: c.className, id: c.id, parent: c.parentElement && c.parentElement.className };
    });
    const videos = [...document.querySelectorAll('video')].map(v => ({ src: v.currentSrc || v.src, poster: v.poster, w: v.getBoundingClientRect().width, loop: v.loop, autoplay: v.autoplay }));
    const anims = document.getAnimations ? document.getAnimations().slice(0, 40).map(a => ({ name: a.animationName || (a.effect && a.effect.getKeyframes && JSON.stringify(a.effect.getKeyframes()).slice(0, 160)), dur: a.effect && a.effect.getTiming().duration, target: a.effect && a.effect.target && (a.effect.target.className + '').slice(0, 60) })) : [];
    const links = [...document.querySelectorAll('a,button')].filter(e => e.offsetParent).slice(0, 120).map(e => {
      const r = e.getBoundingClientRect(); return { tag: e.tagName, text: (e.innerText || e.getAttribute('aria-label') || '').trim().slice(0, 50), href: e.getAttribute('href'), x: Math.round(r.x), y: Math.round(r.y + scrollY), w: Math.round(r.width), h: Math.round(r.height) };
    });
    return {
      title: document.title, url: location.href, height: document.documentElement.scrollHeight,
      bodyBg: getComputedStyle(document.body).backgroundColor, bodyFont: getComputedStyle(document.body).fontFamily,
      fonts: cnt(cs.map(s => s.fontFamily.split(',')[0])), sizes: cnt(cs.map(s => s.fontSize)),
      colors: cnt(cs.map(s => s.color)), bgs: cnt(cs.map(s => s.backgroundColor).filter(c => c !== 'rgba(0, 0, 0, 0)')),
      bgImages: cnt(cs.map(s => s.backgroundImage).filter(b => b !== 'none').map(b => b.slice(0, 140))),
      radii: cnt(cs.map(s => s.borderRadius).filter(r => r !== '0px')), shadows: cnt(cs.map(s => s.boxShadow).filter(b => b !== 'none').map(b => b.slice(0, 120))),
      transitions: cnt(cs.map(s => s.transition).filter(t => t && t !== 'all 0s ease 0s' && !t.startsWith('all 0s')).map(t => t.slice(0, 120))),
      backdrop: cnt(cs.map(s => s.backdropFilter).filter(b => b && b !== 'none')), blend: cnt(cs.map(s => s.mixBlendMode).filter(b => b !== 'normal')),
      gaps: cnt(cs.map(s => s.gap).filter(g => g && g !== 'normal')), paddings: cnt(cs.map(s => s.padding).filter(p => p !== '0px')),
      maxWidths: cnt(cs.map(s => s.maxWidth).filter(m => m !== 'none')),
      headings: heads, canvases, videos, anims, links,
      scripts: [...document.scripts].map(s => s.src).filter(Boolean).slice(0, 60),
      cssVars: (() => { const v = {}; const r = getComputedStyle(document.documentElement); for (const sheet of document.styleSheets) { try { for (const rule of sheet.cssRules) { if (rule.selectorText === ':root' && rule.style) for (const p of rule.style) if (p.startsWith('--')) v[p] = r.getPropertyValue(p).trim(); } } catch (e) {} } return Object.fromEntries(Object.entries(v).slice(0, 200)); })(),
      text: document.body.innerText.slice(0, 12000),
    };
  });
  fs.writeFileSync(`${out}/facts.json`, JSON.stringify(facts, null, 1));
  console.log(JSON.stringify({ title: facts.title, url: facts.url, height: facts.height, shots: i, canvases: facts.canvases.length, videos: facts.videos.length }));
  await ctx.close();
  await browser.close().catch(() => {});
})();
